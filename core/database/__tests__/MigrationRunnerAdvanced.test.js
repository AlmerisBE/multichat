const fs = require('fs');
const os = require('os');
const path = require('path');
const MigrationRunner = require('../MigrationRunner');
const Logger = require('../../utils/Logger');

jest.mock('../../utils/Logger', () => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn()
}));

describe('MigrationRunner - Collisions, Checksums SHA-256, Sauvegarde & Mode hors-transaction', () => {
    let tmpDir;
    let coreVigDir;

    beforeEach(() => {
        jest.clearAllMocks();
        jest.spyOn(process, 'exit').mockImplementation(() => {});
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'focal-mig-'));
        coreVigDir = path.join(tmpDir, 'core-migrations');
        fs.mkdirSync(coreVigDir, { recursive: true });
    });

    afterEach(() => {
        jest.restoreAllMocks();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('devrait bloquer le démarrage en cas de collision de préfixe numérique entre deux plugins', async () => {
        const pluginADir = path.join(tmpDir, 'plugins', 'alpha', 'migrations');
        const pluginBDir = path.join(tmpDir, 'plugins', 'beta', 'migrations');
        fs.mkdirSync(pluginADir, { recursive: true });
        fs.mkdirSync(pluginBDir, { recursive: true });

        fs.writeFileSync(path.join(pluginADir, '019_alpha_table.js'), 'module.exports = { up: async () => {} };');
        fs.writeFileSync(path.join(pluginBDir, '019_beta_table.js'), 'module.exports = { up: async () => {} };');

        const dbMock = {
            run: jest.fn().mockResolvedValue(),
            get: jest.fn().mockResolvedValue(null)
        };

        const runner = new MigrationRunner(dbMock, { baseDir: tmpDir, coreMigrationsDir: coreVigDir });
        await runner.run();

        expect(Logger.error).toHaveBeenCalledWith(
            '[DB-CRITICAL] Échec du moteur de migration :',
            expect.stringContaining("Collision d'index de migration '019'")
        );
        expect(process.exit).toHaveBeenCalledWith(1);
    });

    it('devrait créer un backup pré-migration (VACUUM INTO), enregistrer le checksum et alerter en cas de dérive', async () => {
        const dbFile = path.join(tmpDir, 'multichat.db');
        fs.writeFileSync(dbFile, 'fake-sqlite-header');
        const migFile = path.join(coreVigDir, '001_init.js');
        fs.writeFileSync(migFile, 'module.exports = { up: async (run) => { await run("CREATE TABLE t1 (id INT)"); } };');

        const appliedMap = new Map();
        const dbMock = {
            dbPath: dbFile,
            run: jest.fn(async (sql, params) => {
                if (sql.startsWith('VACUUM INTO')) {
                    const m = sql.match(/VACUUM INTO '([^']+)'/);
                    if (m) fs.writeFileSync(m[1], 'backup-bytes');
                }
                if (sql.includes('INSERT INTO _migrations')) {
                    appliedMap.set(params[0], { name: params[0], checksum: params[1], executed_at: '2026-12-29' });
                }
            }),
            get: jest.fn(async (sql, params) => {
                if (sql.includes('FROM _migrations')) return appliedMap.get(params[0]) || null;
                return null;
            })
        };

        const runner = new MigrationRunner(dbMock, { baseDir: tmpDir, coreMigrationsDir: coreVigDir });
        await runner.run();

        // Vérifie que la sauvegarde pré-migration a été générée
        const backupsDir = path.join(tmpDir, 'backups');
        expect(fs.existsSync(backupsDir)).toBe(true);
        expect(fs.readdirSync(backupsDir).some((f) => f.startsWith('multichat_pre_001_init_'))).toBe(true);

        // Vérifie que le checksum SHA-256 a été stocké
        const stored = appliedMap.get('001_init.js');
        expect(stored).toBeDefined();
        expect(stored.checksum).toMatch(/^[a-f0-9]{64}$/);

        // Modifie le fichier après coup et vérifie l'alerte de dérive
        fs.writeFileSync(migFile, 'module.exports = { up: async (run) => { await run("CREATE TABLE t1_modified (id INT)"); } };');
        await runner.run();
        expect(Logger.warn).toHaveBeenCalledWith(expect.stringContaining("a été modifié après son application"));
    });

    it('devrait supporter transactional: false avec désactivation temporaire des foreign_keys', async () => {
        const migFile = path.join(coreVigDir, '002_rebuild.js');
        fs.writeFileSync(
            migFile,
            'module.exports = { transactional: false, up: async (run) => { await run("ALTER TABLE old RENAME TO new"); } };'
        );

        const sqlCalls = [];
        const dbMock = {
            run: jest.fn(async (sql) => sqlCalls.push(sql.trim())),
            get: jest.fn().mockResolvedValue(null)
        };

        const runner = new MigrationRunner(dbMock, { baseDir: tmpDir, coreMigrationsDir: coreVigDir });
        await runner.run();

        expect(sqlCalls).toContain('PRAGMA foreign_keys = OFF');
        expect(sqlCalls).toContain('ALTER TABLE old RENAME TO new');
        expect(sqlCalls).toContain('PRAGMA foreign_keys = ON');
        expect(sqlCalls).not.toContain('BEGIN TRANSACTION');
    });

    it('getStatus() devrait lister proprement les migrations appliquées et en attente', async () => {
        fs.writeFileSync(path.join(coreVigDir, '001_done.js'), 'module.exports = { up: async () => {} };');
        fs.writeFileSync(path.join(coreVigDir, '002_todo.js'), 'module.exports = { up: async () => {} };');

        const dbMock = {
            run: jest.fn().mockResolvedValue(),
            get: jest.fn(async (_, params) => (params[0] === '001_done.js' ? { name: '001_done.js', executed_at: '2026-12-29' } : null))
        };

        const runner = new MigrationRunner(dbMock, { baseDir: tmpDir, coreMigrationsDir: coreVigDir });
        const status = await runner.getStatus();

        expect(status.total).toBe(2);
        expect(status.applied).toHaveLength(1);
        expect(status.applied[0].name).toBe('001_done.js');
        expect(status.pending).toHaveLength(1);
        expect(status.pending[0].name).toBe('002_todo.js');
    });
});
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const Logger = require('../utils/Logger');

class MigrationRunner {
    /**
     * @param {Object} dbManager - Instance du DatabaseManager injectée
     * @param {Object} [options] - Options optionnelles (ex: baseDir personnalisé pour les tests)
     */
    constructor(dbManager, options = {}) {
        this.dbManager = dbManager;
        this.baseDir = options.baseDir || path.join(__dirname, '../../');
        this.coreMigrationsDir = options.coreMigrationsDir || path.join(__dirname, 'migrations');
        this.maxBackups = options.maxBackups || 10;
    }

    /**
     * Scanne les dossiers Core, Modules et Plugins pour agréger les fichiers de migration
     */
    discoverMigrations() {
        const migrationDirs = [this.coreMigrationsDir];

        const modulesDir = path.join(this.baseDir, 'modules');
        if (fs.existsSync(modulesDir)) {
            const folders = fs.readdirSync(modulesDir) || [];
            folders.forEach((folder) => {
                const mDir = path.join(modulesDir, folder, 'migrations');
                if (fs.existsSync(mDir)) migrationDirs.push(mDir);
            });
        }

        const pluginsDir = path.join(this.baseDir, 'plugins');
        if (fs.existsSync(pluginsDir)) {
            const folders = fs.readdirSync(pluginsDir) || [];
            folders.forEach((folder) => {
                const pDir = path.join(pluginsDir, folder, 'migrations');
                if (fs.existsSync(pDir)) migrationDirs.push(pDir);
            });
        }

        const allMigrations = [];
        migrationDirs.forEach((dir) => {
            if (fs.existsSync(dir)) {
                const files = (fs.readdirSync(dir) || []).filter((f) => f.endsWith('.js'));
                files.forEach((file) => {
                    allMigrations.push({ name: file, fullPath: path.join(dir, file) });
                });
            }
        });

        allMigrations.sort((a, b) => a.name.localeCompare(b.name));
        this._validateNoCollisions(allMigrations);
        return allMigrations;
    }

    /**
     * Vérifie l'absence de doublons de noms ou de préfixes numériques (ex: deux '019_*.js')
     * @private
     */
    _validateNoCollisions(migrations) {
        const seenNames = new Map();
        const seenPrefixes = new Map();

        for (const m of migrations) {
            if (seenNames.has(m.name)) {
                throw new Error(
                    `Collision de nom de migration '${m.name}' entre '${seenNames.get(m.name)}' et '${m.fullPath}'`
                );
            }
            seenNames.set(m.name, m.fullPath);

            const prefixMatch = m.name.match(/^(\d+)_/);
            if (prefixMatch) {
                const prefix = prefixMatch[1];
                if (seenPrefixes.has(prefix)) {
                    throw new Error(
                        `Collision d'index de migration '${prefix}' entre '${seenPrefixes.get(prefix)}' et '${m.name}'`
                    );
                }
                seenPrefixes.set(prefix, m.name);
            }
        }
    }

    /**
     * Calcule l'empreinte SHA-256 d'un fichier de migration
     * @private
     */
    _computeChecksum(fullPath) {
        try {
            if (typeof fs.readFileSync !== 'function') return null;
            const content = fs.readFileSync(fullPath, 'utf8');
            if (typeof content !== 'string' && !Buffer.isBuffer(content)) return null;
            return crypto.createHash('sha256').update(content).digest('hex');
        } catch (_) {
            return null;
        }
    }

    /**
     * Crée une sauvegarde atomique SQLite (VACUUM INTO) uniquement avant d'appliquer de nouvelles migrations
     * @private
     */
    async _createPreMigrationBackup(runAsync, firstMigrationName) {
        const dbPath = this.dbManager?.dbPath;
        if (!dbPath || dbPath === ':memory:' || !fs.existsSync(dbPath)) return null;

        try {
            const backupsDir = path.join(path.dirname(dbPath), 'backups');
            if (typeof fs.mkdirSync === 'function' && !fs.existsSync(backupsDir)) {
                fs.mkdirSync(backupsDir, { recursive: true });
            }

            const stamp = new Date().toISOString().replace(/[:.]/g, '-');
            const safeLabel = firstMigrationName.replace(/\.js$/, '');
            const backupPath = path.join(backupsDir, `multichat_pre_${safeLabel}_${stamp}.db`);
            const escapedPath = backupPath.replace(/'/g, "''");

            try {
                await runAsync(`VACUUM INTO '${escapedPath}'`);
            } catch (_) {
                if (typeof fs.copyFileSync === 'function') {
                    fs.copyFileSync(dbPath, backupPath);
                }
            }

            Logger.info(`[DB-MIGRATION] 💾 Sauvegarde pré-migration créée : ${backupPath}`);

            // Rotation : conserve uniquement les N sauvegardes automatiques les plus récentes
            if (typeof fs.readdirSync === 'function' && typeof fs.unlinkSync === 'function') {
                const existing = (fs.readdirSync(backupsDir) || [])
                    .filter((f) => f.startsWith('multichat_pre_') && f.endsWith('.db'))
                    .sort()
                    .reverse();
                for (const oldFile of existing.slice(this.maxBackups)) {
                    try { fs.unlinkSync(path.join(backupsDir, oldFile)); } catch (_) {}
                }
            }

            return backupPath;
        } catch (err) {
            const logWarn = Logger.warn || Logger.info;
            logWarn(`[DB-MIGRATION] Impossible de créer la sauvegarde préventive : ${err.message}`);
            return null;
        }
    }

    /**
     * Retourne l'état détaillé des migrations (appliquées vs en attente) sans les exécuter
     */
    async getStatus() {
        const runAsync = (query, params = []) => this.dbManager.run(query, params);
        const getAsync = (query, params = []) => this.dbManager.get(query, params);

        await runAsync(`
            CREATE TABLE IF NOT EXISTS _migrations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT UNIQUE NOT NULL,
                checksum TEXT,
                executed_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        `);

        const allMigrations = this.discoverMigrations();
        const applied = [];
        const pending = [];

        for (const migration of allMigrations) {
            const row = await getAsync(`SELECT * FROM _migrations WHERE name = ?`, [migration.name]);
            const currentChecksum = this._computeChecksum(migration.fullPath);

            if (row) {
                const checksumMatch = !row.checksum || !currentChecksum || row.checksum === currentChecksum;
                applied.push({
                    name: migration.name,
                    executed_at: row.executed_at || null,
                    checksumMatch
                });
            } else {
                pending.push({
                    name: migration.name,
                    fullPath: migration.fullPath
                });
            }
        }

        return { applied, pending, total: allMigrations.length };
    }

    async run() {
        const runAsync = (query, params = []) => this.dbManager.run(query, params);
        const getAsync = (query, params = []) => this.dbManager.get(query, params);

        try {
            // 1. Création de la table de suivi des migrations (avec colonne checksum)
            await runAsync(`
                CREATE TABLE IF NOT EXISTS _migrations (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT UNIQUE NOT NULL,
                    checksum TEXT,
                    executed_at DATETIME DEFAULT CURRENT_TIMESTAMP
                )
            `);

            // 2. Découverte et validation d'unicité des fichiers de migration
            const allMigrations = this.discoverMigrations();

            // 3. Identification des migrations en attente et contrôle d'intégrité SHA-256
            const pendingMigrations = [];
            for (const migration of allMigrations) {
                const row = await getAsync(`SELECT * FROM _migrations WHERE name = ?`, [migration.name]);
                const currentChecksum = this._computeChecksum(migration.fullPath);

                if (row) {
                    if (row.checksum && currentChecksum && row.checksum !== currentChecksum) {
                        const logWarn = Logger.warn || Logger.info;
                        logWarn(
                            `[DB-MIGRATION] ⚠️ Attention : le fichier '${migration.name}' a été modifié après son application en base !`
                        );
                    }
                } else {
                    pendingMigrations.push({ ...migration, checksum: currentChecksum });
                }
            }

            // 4. Si de nouvelles migrations doivent passer : migration douce de _migrations + sauvegarde SQLite
            if (pendingMigrations.length > 0) {
                try {
                    await runAsync(`ALTER TABLE _migrations ADD COLUMN checksum TEXT`);
                } catch (_) {
                    // Colonne déjà présente
                }

                await this._createPreMigrationBackup(runAsync, pendingMigrations[0].name);

                for (const migration of pendingMigrations) {
                    Logger.info(`[DB-MIGRATION] ⏳ Exécution de la migration : ${migration.name}...`);
                    const migrationScript = require(migration.fullPath);

                    if (migrationScript.transactional === false) {
                        // Mode reconstruction de table SQLite (autorise PRAGMA foreign_keys = OFF hors transaction)
                        await runAsync('PRAGMA foreign_keys = OFF');
                        try {
                            await migrationScript.up(runAsync);
                            const fkViolation = await getAsync('PRAGMA foreign_keys_check');
                            if (fkViolation) {
                                throw new Error(`Violation d'intégrité référentielle détectée dans ${migration.name}`);
                            }
                            await runAsync(
                                `INSERT INTO _migrations (name, checksum) VALUES (?, ?)`,
                                [migration.name, migration.checksum]
                            );
                            Logger.info(`[DB-MIGRATION] ✅ Migration hors-transaction ${migration.name} appliquée avec succès.`);
                        } finally {
                            await runAsync('PRAGMA foreign_keys = ON');
                        }
                    } else {
                        await runAsync('BEGIN TRANSACTION');
                        try {
                            await migrationScript.up(runAsync);
                            await runAsync(
                                `INSERT INTO _migrations (name, checksum) VALUES (?, ?)`,
                                [migration.name, migration.checksum]
                            );
                            await runAsync('COMMIT');
                            Logger.info(`[DB-MIGRATION] ✅ Migration ${migration.name} appliquée avec succès.`);
                        } catch (migrationError) {
                            await runAsync('ROLLBACK');
                            throw migrationError;
                        }
                    }
                }
            }

            Logger.info(`[DB] Base de données synchronisée et à jour.`);
        } catch (error) {
            Logger.error(`[DB-CRITICAL] Échec du moteur de migration :`, error.message);
            process.exit(1);
        }
    }
}

module.exports = MigrationRunner;
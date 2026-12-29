const fs = require('fs');
const path = require('path');
const Logger = require('../utils/Logger');

class MigrationRunner {
    /**
     * @param {Object} dbManager - Instance du DatabaseManager injectée
     */
    constructor(dbManager) {
        this.dbManager = dbManager;
    }

    async run() {
        // Utilitaires internes pour transformer sqlite3 (callbacks) en Promesses
        const runAsync = (query, params = []) => this.dbManager.run(query, params);
        const getAsync = (query, params = []) => this.dbManager.get(query, params);

        try {
            // 1. Création de la table de suivi des migrations
            await runAsync(`
                CREATE TABLE IF NOT EXISTS _migrations (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT UNIQUE NOT NULL,
                    executed_at DATETIME DEFAULT CURRENT_TIMESTAMP
                )
            `);

            // 2. SCAN DYNAMIQUE : Liste tous les dossiers potentiels de migrations
            const baseDir = path.join(__dirname, '../../');
            const migrationDirs = [path.join(__dirname, 'migrations')]; // Le dossier Core en premier

            // Scan des Modules
            const modulesDir = path.join(baseDir, 'modules');
            if (fs.existsSync(modulesDir)) {
                fs.readdirSync(modulesDir).forEach(folder => {
                    const mDir = path.join(modulesDir, folder, 'migrations');
                    if (fs.existsSync(mDir)) migrationDirs.push(mDir);
                });
            }

            // Scan des Plugins
            const pluginsDir = path.join(baseDir, 'plugins');
            if (fs.existsSync(pluginsDir)) {
                fs.readdirSync(pluginsDir).forEach(folder => {
                    const pDir = path.join(pluginsDir, folder, 'migrations');
                    if (fs.existsSync(pDir)) migrationDirs.push(pDir);
                });
            }

            // 3. AGRÉGATION : Collecte tous les fichiers
            let allMigrations = [];
            migrationDirs.forEach(dir => {
                if (fs.existsSync(dir)) {
                    const files = fs.readdirSync(dir).filter(f => f.endsWith('.js'));
                    files.forEach(file => {
                        allMigrations.push({ name: file, fullPath: path.join(dir, file) });
                    });
                }
            });

            // Tri alphabétique sur le nom du fichier pour garantir l'ordre de dépendance
            allMigrations.sort((a, b) => a.name.localeCompare(b.name));

            // 4. Exécution chronologique
            for (const migration of allMigrations) {
                const row = await getAsync(`SELECT name FROM _migrations WHERE name = ?`, [migration.name]);

                if (!row) {
                    Logger.info(`[DB-MIGRATION] ⏳ Exécution de la migration : ${migration.name}...`);
                    const migrationScript = require(migration.fullPath);

                    await runAsync('BEGIN TRANSACTION');
                    try {
                        await migrationScript.up(runAsync);
                        await runAsync(`INSERT INTO _migrations (name) VALUES (?)`, [migration.name]);
                        await runAsync('COMMIT');
                        Logger.info(`[DB-MIGRATION] ✅ Migration ${migration.name} appliquée avec succès.`);
                    } catch (migrationError) {
                        await runAsync('ROLLBACK');
                        throw migrationError;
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
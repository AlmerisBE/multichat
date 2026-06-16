const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const Logger = require('../utils/Logger');

class DatabaseManager {
    /**
     * @param {string} [customDbPath] - Chemin optionnel vers un fichier SQLite personnalisé
     */
    constructor(customDbPath) {
        this.dbPath = customDbPath || path.join(__dirname, '../../data/multichat.db');
        Logger.info(`[DB] Connexion à la base de données : ${this.dbPath}`);

        this.db = new sqlite3.Database(this.dbPath, (err) => {
            if (err) {
                Logger.error(`[DB] Erreur critique d'ouverture SQLite :`, err.message);
            } else {
                // Configuration avancée et optimisations du moteur SQLite
                this.db.serialize(() => {
                    // 1. Activation du Write-Ahead Logging (Performances concurrentes)
                    this.db.run('PRAGMA journal_mode = WAL;');

                    // 2. Synchronisation optimisée (Fait confiance à l'OS pour les écritures disques)
                    this.db.run('PRAGMA synchronous = NORMAL;');

                    // 3. File d'attente intelligente (Évite l'erreur SQLITE_BUSY en attendant jusqu'à 5s)
                    this.db.run('PRAGMA busy_timeout = 5000;');

                    // 4. Sécurité : Activation stricte des clés étrangères (Cascades)
                    this.db.run('PRAGMA foreign_keys = ON;');
                });
                Logger.info(`[DB] Mode WAL et optimisations de concurrence activés.`);
            }
        });
    }

    /**
     * Moteur de Migration Séquentielle Automatique Globalisé
     * @private
     */
    async _runMigrations() {
        const fs = require('fs');
        const path = require('path');

        // Utilitaires internes pour transformer sqlite3 (callbacks) en Promesses (async/await)
        const runAsync = (query, params = []) => new Promise((resolve, reject) => this.db.run(query, params, err => err ? reject(err) : resolve()));
        const getAsync = (query, params = []) => new Promise((resolve, reject) => this.db.get(query, params, (err, row) => err ? reject(err) : resolve(row)));

        try {
            // 1. Création de la table de suivi des migrations
            await runAsync(`
                CREATE TABLE IF NOT EXISTS _migrations (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT UNIQUE NOT NULL,
                    executed_at DATETIME DEFAULT CURRENT_TIMESTAMP
                )
            `);

            // 2. ⚡ SCAN DYNAMIQUE : On liste tous les dossiers potentiels de migrations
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

            // 3. ⚡ AGRÉGATION : On collecte tous les fichiers
            let allMigrations = [];
            migrationDirs.forEach(dir => {
                if (fs.existsSync(dir)) {
                    const files = fs.readdirSync(dir).filter(f => f.endsWith('.js'));
                    files.forEach(file => {
                        allMigrations.push({ name: file, fullPath: path.join(dir, file) });
                    });
                }
            });

            // Tri alphabétique sur le nom du fichier (001, 002, 014...) pour garantir l'ordre de dépendance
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

    // ==========================================================================
    // 🛠️ API GÉNÉRIQUE (Passerelle asynchrone pour les dépôts/repositories)
    // ==========================================================================

    /**
     * Exécute une requête d'écriture (INSERT, UPDATE, DELETE)
     * @param {string} sql - Requête SQL brute
     * @param {Array} params - Paramètres de liaison
     * @returns {Promise<Object>} L'objet 'this' de sqlite3 contenant lastID et changes
     */
    async run(sql, params = []) {
        return new Promise((resolve, reject) => {
            this.db.run(sql, params, function (err) {
                if (err) reject(err);
                else resolve(this); // L'objet 'this' de sqlite3 contient lastID et changes
            });
        });
    }

    /**
     * Exécute une requête de lecture pour un résultat unique (SELECT ... LIMIT 1)
     * @param {string} sql - Requête SQL brute
     * @param {Array} params - Paramètres de liaison
     * @returns {Promise<Object|null>} L'enregistrement trouvé ou null
     */
    async get(sql, params = []) {
        return new Promise((resolve, reject) => {
            this.db.get(sql, params, (err, row) => {
                if (err) reject(err);
                else resolve(row || null);
            });
        });
    }

    /**
     * Exécute une requête de lecture pour une liste complète de résultats (SELECT)
     * @param {string} sql - Requête SQL brute
     * @param {Array} params - Paramètres de liaison
     * @returns {Promise<Array>} Tableau contenant les enregistrements (vide si aucun résultat)
     */
    async all(sql, params = []) {
        return new Promise((resolve, reject) => {
            this.db.all(sql, params, (err, rows) => {
                if (err) reject(err);
                else resolve(rows || []);
            });
        });
    }

    // ==========================================================================
    // 🔌 PROTOCOLES DE NETTOYAGE
    // ==========================================================================

    /**
     * Fermeture propre de la ressource (Utile pour les tests ou arrêts serveurs)
     * @returns {Promise<void>}
     */
    close() {
        return new Promise((resolve, reject) => {
            this.db.close((err) => {
                if (err) reject(err);
                else resolve();
            });
        });
    }
}

// 🔌 EXPORT DU SINGLETON : Une unique instance partagée par toute l'application
module.exports = new DatabaseManager();

// 💡 BONUS : Exposition de la classe brute isolée pour les fichiers de tests unitaires
module.exports.DatabaseManager = DatabaseManager;
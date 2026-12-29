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

                    // 5. Performances NAS : Tris temporaires en RAM et cache de pages de 16 Mo
                    this.db.run('PRAGMA temp_store = MEMORY;');
                    this.db.run('PRAGMA cache_size = -16000;');
                });
                Logger.info(`[DB] Mode WAL et optimisations de concurrence activés.`);
            }
        });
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
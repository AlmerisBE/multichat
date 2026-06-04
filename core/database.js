const sqlite3 = require('sqlite3').verbose();
const path = require('path');

class DatabaseManager {
    /**
     * @param {string} [customDbPath] - Chemin optionnel vers un fichier SQLite personnalisé
     */
    constructor(customDbPath) {
        // 🛠️ INJECTION : Si un chemin est fourni, on l'utilise. Sinon, on prend le chemin par défaut.
        this.dbPath = customDbPath || path.join(__dirname, '../data/multichat.db');
        
        console.log(`[DB] Connexion à la base de données : ${this.dbPath}`);
        
        this.db = new sqlite3.Database(this.dbPath, (err) => {
            if (err) {
                console.error(`[DB] Erreur critique d'ouverture SQLite :`, err.message);
            }
        });

        // Initialisation automatique des structures de tables
        this._initTables();
    }

    /**
     * Crée l'ossature des tables de production si elles n'existent pas
     * @private
     */
    _initTables() {
        this.db.serialize(() => {
            // Table des tokens d'authentification des plateformes
            this.db.run(`
                CREATE TABLE IF NOT EXISTS oauth_tokens (
                    platform TEXT PRIMARY KEY,
                    tokens_json TEXT,
                    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
                )
            `);

            // Table de l'historique événementiel d'activité du direct
            this.db.run(`
                CREATE TABLE IF NOT EXISTS stream_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    platform TEXT,
                    type TEXT,          -- 'sub', 'sub_gift', 'cheer', 'redeem', 'superchat'
                    username TEXT,
                    detail_text TEXT,   -- Message optionnel ou détails (ex: "Niveau 3", "100 Bits")
                    timestamp INTEGER
                )
            `);
        });
    }

    /**
     * Sauvegarde ou écrase les jetons d'accès d'une API
     */
    saveTokens(platform, tokens) {
        return new Promise((resolve, reject) => {
            const query = `INSERT OR REPLACE INTO oauth_tokens (platform, tokens_json, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)`;
            this.db.run(query, [platform, JSON.stringify(tokens)], (err) => {
                if (err) reject(err);
                else resolve(true);
            });
        });
    }

    /**
     * Extrait les jetons JSON décodés d'une API
     */
    getTokens(platform) {
        return new Promise((resolve, reject) => {
            const query = `SELECT tokens_json FROM oauth_tokens WHERE platform = ?`;
            this.db.get(query, [platform], (err, row) => {
                if (err) reject(err);
                else resolve(row ? JSON.parse(row.tokens_json) : null);
            });
        });
    }

    /**
     * Enregistre un événement de flux (Alerte, Points) en base
     */
    logStreamEvent(event) {
        return new Promise((resolve, reject) => {
            const query = `INSERT INTO stream_events (platform, type, username, detail_text, timestamp) VALUES (?, ?, ?, ?, ?)`;
            this.db.run(query, [event.platform, event.type, event.username, event.detail_text, event.timestamp], function(err) {
                if (err) reject(err);
                else resolve(this.lastID);
            });
        });
    }

    /**
     * Récupère l'historique récent de l'activité du stream
     */
    getRecentEvents(limit = 50) {
        return new Promise((resolve, reject) => {
            const query = `SELECT * FROM stream_events ORDER BY timestamp DESC LIMIT ?`;
            this.db.all(query, [limit], (err, rows) => {
                if (err) reject(err);
                else resolve(rows || []);
            });
        });
    }

    /**
     * Purge définitivement les lignes de tokens d'une plateforme
     */
    deleteTokens(platform) {
        return new Promise((resolve, reject) => {
            const query = `DELETE FROM oauth_tokens WHERE platform = ?`;
            this.db.run(query, [platform], (err) => {
                if (err) {
                    console.error(`[DB] Échec de la purge des jetons pour ${platform} :`, err.message);
                    reject(err);
                } else {
                    console.log(`[DB] Jetons purgés avec succès pour la plateforme : ${platform}`);
                    resolve();
                }
            });
        });
    }

    /**
     * Fermeture propre de la ressource (Optionnel, utile pour les tests ou arrêts serveurs)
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

// 🔌 EXPORT DU SINGLETON : On exporte une unique instance partagée par toute l'application
module.exports = new DatabaseManager();

// 💡 BONUS : On expose aussi la classe brute au cas où vous auriez besoin d'instancier 
// une base totalement isolée (très utile pour les fichiers de tests unitaires).
module.exports.DatabaseManager = DatabaseManager;
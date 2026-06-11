const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const Logger = require('../utils/Logger');

class DatabaseManager {
    /**
     * @param {string} [customDbPath] - Chemin optionnel vers un fichier SQLite personnalisé
     */
    constructor(customDbPath) {
        // 🛠️ INJECTION : Si un chemin est fourni, on l'utilise. Sinon, on prend le chemin par défaut.
        this.dbPath = customDbPath || path.join(__dirname, '../../data/multichat.db');
        
        Logger.info(`[DB] Connexion à la base de données : ${this.dbPath}`);
        
        this.db = new sqlite3.Database(this.dbPath, (err) => {
            if (err) {
                Logger.error(`[DB] Erreur critique d'ouverture SQLite :`, err.message);
            }
        });

        // Initialisation automatique des structures de tables
        this._initTables();
    }

    /**
     * Crée l'ossature des tables si elles n'existent pas
     * @private
     */
    _initTables() {
        this.db.serialize(() => {
            // 👤 TABLE UTILISATEURS : Correction des "NOT EXISTS" en "NOT NULL"
            this.db.run(`
                CREATE TABLE IF NOT EXISTS users (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    username TEXT UNIQUE NOT NULL,
                    password_hash TEXT NOT NULL,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
                )
            `);

            // 🔄 TABLE TOKENS : Correction des "NOT EXISTS" en "NOT NULL"
            this.db.run(`
                CREATE TABLE IF NOT EXISTS oauth_tokens (
                    user_id INTEGER,
                    platform TEXT,
                    tokens_json TEXT,
                    is_enabled INTEGER DEFAULT 1, -- 0 = désactivé, 1 = activé
                    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (user_id, platform),
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                )
            `);

            // 🔔 TABLE EVENTS : Structure déjà saine
            this.db.run(`
                CREATE TABLE IF NOT EXISTS stream_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER,
                    platform TEXT,
                    type TEXT,
                    username TEXT,
                    detail_text TEXT,
                    timestamp INTEGER,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                )
            `);

            // 🎬 TABLE PLAYER CONFIGS (Widgets OBS Découplés)
            this.db.run(`
                CREATE TABLE IF NOT EXISTS player_configs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER,
                    uuid TEXT UNIQUE NOT NULL,
                    name TEXT NOT NULL,
                    twitch_channel TEXT,
                    youtube_playlist_id TEXT,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
                    UNIQUE(user_id, name) -- 🔒 Empêche les doublons de noms pour un même utilisateur
                )
            `);

            // 📊 TABLE SESSIONS ANALYTICS : Registre des directs (Métriques Premium)
            this.db.run(`
                CREATE TABLE IF NOT EXISTS stream_sessions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER,
                    start_time DATETIME DEFAULT CURRENT_TIMESTAMP,
                    end_time DATETIME,
                    is_premium_analysis INTEGER DEFAULT 0,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                )
            `);

            // 📈 TABLE METRICS LOG : Séries temporelles (Enregistrement par ticks)
            this.db.run(`
                CREATE TABLE IF NOT EXISTS stream_metrics_log (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id INTEGER,
                    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
                    platform TEXT,
                    game_name TEXT,
                    true_viewer_count INTEGER DEFAULT 0,
                    active_chatters_count INTEGER DEFAULT 0,
                    messages_count INTEGER DEFAULT 0,
                    media_played_count INTEGER DEFAULT 0,
                    FOREIGN KEY (session_id) REFERENCES stream_sessions(id) ON DELETE CASCADE
                )
            `);
        });
    }

    // ==========================================================================
    // 👤 GESTION DES UTILISATEURS (Conformité Sécurité / RGPD)
    // ==========================================================================

    /**
     * Crée un nouvel utilisateur avec son mot de passe haché (username stocké en minuscules)
     */
    createUser(username, passwordHash) {
        return new Promise((resolve, reject) => {
            const cleanUsername = username.toLowerCase().trim();
            const query = `INSERT INTO users (username, password_hash) VALUES (?, ?)`;
            this.db.run(query, [cleanUsername, passwordHash], function(err) {
                if (err) reject(err);
                else resolve(this.lastID);
            });
        });
    }

    /**
     * Récupère un utilisateur par son identifiant unique (Insensible à la casse)
     */
    getUserByUsername(username) {
        return new Promise((resolve, reject) => {
            const cleanUsername = username.toLowerCase().trim();
            const query = `SELECT * FROM users WHERE username = ? COLLATE NOCASE`;
            this.db.get(query, [cleanUsername], (err, row) => {
                if (err) reject(err);
                else resolve(row || null);
            });
        });
    }

    // ==========================================================================
    // 🔏 GESTION DES JETONS OAUTH ET COUCHE D'ACTIVATION DES MODULES
    // ==========================================================================

    /**
     * Sauvegarde ou écrase les jetons d'accès d'un utilisateur pour une API
     * @param {number} userId 
     * @param {string} platform 
     * @param {Object} tokens 
     */
    saveTokens(userId, platform, tokens) {
        return new Promise((resolve, reject) => {
            const query = `
                INSERT INTO oauth_tokens (user_id, platform, tokens_json, updated_at) 
                VALUES (?, ?, ?, CURRENT_TIMESTAMP)
                ON CONFLICT(user_id, platform) DO UPDATE SET
                    tokens_json = excluded.tokens_json,
                    updated_at = CURRENT_TIMESTAMP
            `;
            this.db.run(query, [userId, platform, JSON.stringify(tokens)], (err) => {
                if (err) reject(err);
                else resolve(true);
            });
        });
    }

    /**
     * Extrait les jetons JSON décodés d'un utilisateur si la plateforme est active
     * @param {number} userId 
     * @param {string} platform 
     * @returns {Promise<Object|null>}
     */
    getTokens(userId, platform) {
        return new Promise((resolve, reject) => {
            const query = `SELECT tokens_json FROM oauth_tokens WHERE user_id = ? AND platform = ? AND is_enabled = 1`;
            this.db.get(query, [userId, platform], (err, row) => {
                if (err) reject(err);
                else resolve(row ? JSON.parse(row.tokens_json) : null);
            });
        });
    }

    /**
     * Récupère le statut OAuth brut et d'activation d'un module pour un utilisateur
     * @param {number} userId
     * @param {string} platform
     * @returns {Promise<Object|null>}
     */
    getPlatformOAuthConfig(userId, platform) {
        return new Promise((resolve, reject) => {
            const query = `SELECT tokens_json, is_enabled FROM oauth_tokens WHERE user_id = ? AND platform = ?`;
            this.db.get(query, [userId, platform], (err, row) => {
                if (err) reject(err);
                else resolve(row || null);
            });
        });
    }

    /**
     * Active ou désactive logiciellement l'accès d'une plateforme (Principe RGPD de non-scrutation)
     * @param {number} userId 
     * @param {string} platform 
     * @param {number} isEnabled - 0 pour Désactivé, 1 pour Activé
     */
    updatePlatformStatus(userId, platform, isEnabled) {
        return new Promise((resolve, reject) => {
            const query = `
                INSERT INTO oauth_tokens (user_id, platform, tokens_json, is_enabled, updated_at)
                VALUES (?, ?, NULL, ?, CURRENT_TIMESTAMP)
                ON CONFLICT(user_id, platform) DO UPDATE SET
                    is_enabled = excluded.is_enabled,
                    updated_at = CURRENT_TIMESTAMP
            `;
            this.db.run(query, [userId, platform, isEnabled], (err) => {
                if (err) reject(err);
                else resolve(true);
            });
        });
    }

    /**
     * Récupère le statut actuel d'activation d'une plateforme pour un utilisateur
     * @param {number} userId 
     * @param {string} platform 
     * @returns {Promise<boolean>}
     */
    getPlatformStatus(userId, platform) {
        return new Promise((resolve, reject) => {
            const query = `SELECT is_enabled FROM oauth_tokens WHERE user_id = ? AND platform = ?`;
            this.db.get(query, [userId, platform], (err, row) => {
                if (err) reject(err);
                else resolve(row ? row.is_enabled === 1 : false);
            });
        });
    }

    /**
     * Purge définitivement les lignes de tokens d'un utilisateur pour une plateforme
     * @param {number} userId 
     * @param {string} platform 
     */
    deleteTokens(userId, platform) {
        return new Promise((resolve, reject) => {
            const query = `DELETE FROM oauth_tokens WHERE user_id = ? AND platform = ?`;
            this.db.run(query, [userId, platform], (err) => {
                if (err) {
                    Logger.error(`[DB] Échec de la purge des jetons pour ${platform} (User: ${userId}) :`, err.message);
                    reject(err);
                } else {
                    Logger.info(`[DB] Jetons purgés avec succès pour la plateforme : ${platform} (User: ${userId})`);
                    resolve();
                }
            });
        });
    }

    // ==========================================================================
    // 🔔 INTERACTIONS ET LOGS ÉVÉNEMENTIELS
    // ==========================================================================

    /**
     * Enregistre un événement de flux (Alerte, Points) en base pour un utilisateur
     * @param {number} userId 
     * @param {Object} event 
     */
    logStreamEvent(userId, event) {
        return new Promise((resolve, reject) => {
            const query = `INSERT INTO stream_events (user_id, platform, type, username, detail_text, timestamp) VALUES (?, ?, ?, ?, ?, ?)`;
            this.db.run(query, [userId, event.platform, event.type, event.username, event.detail_text, event.timestamp], function(err) {
                if (err) reject(err);
                else resolve(this.lastID);
            });
        });
    }

    /**
     * Récupère l'historique récent de l'activité du stream d'un utilisateur
     * @param {number} userId 
     * @param {number} [limit=50] 
     */
    getRecentEvents(userId, limit = 50) {
        return new Promise((resolve, reject) => {
            const query = `SELECT * FROM stream_events WHERE user_id = ? ORDER BY timestamp DESC LIMIT ?`;
            this.db.all(query, [userId, limit], (err, rows) => {
                if (err) reject(err);
                else resolve(rows || []);
            });
        });
    }

    // ==========================================================================
    // 🎬 GESTION DES CONFIGURATIONS PLAYER / WIDGETS OBS
    // ==========================================================================

    createPlayerConfig(userId, name, twitchChannel, ytPlaylistId) {
        return new Promise((resolve, reject) => {
            const crypto = require('crypto');
            const uuid = crypto.randomUUID(); // Génère un jeton unique type: 123e4567-e89b-12d3-a456-426614174000
            
            const query = `
                INSERT INTO player_configs (user_id, uuid, name, twitch_channel, youtube_playlist_id) 
                VALUES (?, ?, ?, ?, ?)
            `;
            this.db.run(query, [userId, uuid, name.trim(), twitchChannel?.trim() || null, ytPlaylistId?.trim() || null], function(err) {
                if (err) reject(err); // Déclenchera une erreur si le couple (user_id, name) existe déjà
                else resolve({ id: this.lastID, uuid });
            });
        });
    }

    getPlayerConfigsByUser(userId) {
        return new Promise((resolve, reject) => {
            const query = `SELECT * FROM player_configs WHERE user_id = ? ORDER BY created_at DESC`;
            this.db.all(query, [userId], (err, rows) => {
                if (err) reject(err);
                else resolve(rows || []);
            });
        });
    }

    getPlayerConfigByUuid(uuid) {
        return new Promise((resolve, reject) => {
            const query = `SELECT * FROM player_configs WHERE uuid = ?`;
            this.db.get(query, [uuid], (err, row) => {
                if (err) reject(err);
                else resolve(row || null);
            });
        });
    }

    deletePlayerConfig(userId, configId) {
        return new Promise((resolve, reject) => {
            const query = `DELETE FROM player_configs WHERE user_id = ? AND id = ?`;
            this.db.run(query, [userId, configId], (err) => {
                if (err) reject(err);
                else resolve(true);
            });
        });
    }

    // ==========================================================================
    // 📊 ANALYTICS & DATA LAKE (Statistiques et Engagement)
    // ==========================================================================

    startStreamSession(userId) {
        return new Promise((resolve, reject) => {
            const query = `INSERT INTO stream_sessions (user_id) VALUES (?)`;
            this.db.run(query, [userId], function(err) {
                if (err) reject(err);
                else resolve(this.lastID);
            });
        });
    }

    endStreamSession(sessionId) {
        return new Promise((resolve, reject) => {
            const query = `UPDATE stream_sessions SET end_time = CURRENT_TIMESTAMP WHERE id = ?`;
            this.db.run(query, [sessionId], (err) => {
                if (err) reject(err);
                else resolve();
            });
        });
    }

    logStreamMetric(sessionId, platform, gameName, trueViewers, activeChatters, messagesCount, mediaPlayedCount) {
        return new Promise((resolve, reject) => {
            const query = `
                INSERT INTO stream_metrics_log 
                (session_id, platform, game_name, true_viewer_count, active_chatters_count, messages_count, media_played_count) 
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `;
            this.db.run(query, [sessionId, platform, gameName, trueViewers, activeChatters, messagesCount, mediaPlayedCount], (err) => {
                if (err) reject(err);
                else resolve();
            });
        });
    }

    // ==========================================================================
    // 🔌 PROTOCOLES DE NETTOYAGE
    // ==========================================================================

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
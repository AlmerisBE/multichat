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
                // Configuration avancée du moteur SQLite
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
     * Moteur de Migration Séquentielle Automatique
     * @private
     */
    async _runMigrations() {
        const fs = require('fs');

        // Utilitaires pour transformer sqlite3 (callbacks) en Promesses (async/await)
        const runAsync = (query, params = []) => new Promise((resolve, reject) => this.db.run(query, params, err => err ? reject(err) : resolve()));
        const getAsync = (query, params = []) => new Promise((resolve, reject) => this.db.get(query, params, (err, row) => err ? reject(err) : resolve(row)));

        try {
            // 1. Création de la table de suivi des migrations (si elle n'existe pas)
            await runAsync(`
                CREATE TABLE IF NOT EXISTS _migrations (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT UNIQUE NOT NULL,
                    executed_at DATETIME DEFAULT CURRENT_TIMESTAMP
                )
            `);

            // 2. Lecture du dossier des migrations
            const migrationsDir = path.join(__dirname, 'migrations');
            if (!fs.existsSync(migrationsDir)) fs.mkdirSync(migrationsDir);

            // On récupère les fichiers triés par ordre alphabétique (001, 002, 003...)
            const files = fs.readdirSync(migrationsDir).filter(f => f.endsWith('.js')).sort();

            // 3. Exécution chronologique
            for (const file of files) {
                const row = await getAsync(`SELECT name FROM _migrations WHERE name = ?`, [file]);

                // Si la migration n'a pas encore été jouée sur cette base de données
                if (!row) {
                    Logger.info(`[DB-MIGRATION] ⏳ Exécution de la migration : ${file}...`);

                    const migration = require(path.join(migrationsDir, file));

                    // On encapsule la migration dans une transaction SQL sécurisée
                    await runAsync('BEGIN TRANSACTION');
                    try {
                        await migration.up(runAsync); // On passe notre utilitaire asynchrone au script
                        await runAsync(`INSERT INTO _migrations (name) VALUES (?)`, [file]);
                        await runAsync('COMMIT');
                        Logger.info(`[DB-MIGRATION] ✅ Migration ${file} appliquée avec succès.`);
                    } catch (migrationError) {
                        await runAsync('ROLLBACK');
                        throw migrationError;
                    }
                }
            }
            Logger.info(`[DB] Base de données synchronisée et à jour.`);
        } catch (error) {
            Logger.error(`[DB-CRITICAL] Échec du moteur de migration :`, error.message);
            process.exit(1); // On coupe le serveur si la base de données est corrompue
        }
    }

    // ==========================================================================
    // 👤 GESTION DES UTILISATEURS (Conformité Sécurité / RGPD)
    // ==========================================================================

    /**
     * Crée un nouvel utilisateur avec son mot de passe haché (username stocké en minuscules)
     */
    createUser(username, email, passwordHash) {
        return new Promise((resolve, reject) => {
            const cleanUsername = username.toLowerCase().trim();
            const cleanEmail = email.toLowerCase().trim();
            const query = `INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)`;
            this.db.run(query, [cleanUsername, cleanEmail, passwordHash], function (err) {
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

    /**
     * Récupère le profil public d'un utilisateur (sans le mot de passe)
     */
    getUserProfile(userId) {
        return new Promise((resolve, reject) => {
            const query = `SELECT id, username, first_name, last_name, email, phone, avatar, created_at FROM users WHERE id = ?`;
            this.db.get(query, [userId], (err, row) => {
                if (err) reject(err);
                else resolve(row || null);
            });
        });
    }

    /**
     * Récupère un utilisateur complet par son ID (utilisé pour vérifier l'ancien mot de passe)
     */
    getUserByIdForAuth(userId) {
        return new Promise((resolve, reject) => {
            this.db.get(`SELECT * FROM users WHERE id = ?`, [userId], (err, row) => {
                if (err) reject(err);
                else resolve(row || null);
            });
        });
    }

    /**
     * Met à jour les données personnelles (Gère l'email en attente)
     */
    updateUserProfile(userId, profile, pendingEmailConfig = null) {
        return new Promise((resolve, reject) => {
            let query = `UPDATE users SET first_name = ?, last_name = ?, phone = ?, avatar = ?`;
            let params = [profile.first_name || '', profile.last_name || '', profile.phone || '', profile.avatar || ''];

            // ⚡ Si l'email change, on ne touche PAS à `email` ni à `is_verified`. 
            // On stocke la demande dans `pending_email` avec un délai d'expiration.
            if (pendingEmailConfig) {
                query += `, pending_email = ?, verification_token = ?, verification_expires = ?`;
                params.push(pendingEmailConfig.email, pendingEmailConfig.token, pendingEmailConfig.expires);
            }

            query += ` WHERE id = ?`;
            params.push(userId);

            this.db.run(query, params, (err) => {
                if (err) reject(err);
                else resolve(true);
            });
        });
    }

    /**
     * Change le mot de passe
     */
    updateUserPassword(userId, newPasswordHash) {
        return new Promise((resolve, reject) => {
            this.db.run(`UPDATE users SET password_hash = ? WHERE id = ?`, [newPasswordHash, userId], (err) => {
                if (err) reject(err);
                else resolve(true);
            });
        });
    }

    /**
     * Récupère un utilisateur complet par son ID
     */
    getUserById(userId) {
        return new Promise((resolve, reject) => {
            this.db.get(`SELECT * FROM users WHERE id = ?`, [userId], (err, row) => {
                if (err) reject(err);
                else resolve(row || null);
            });
        });
    }

    /**
     * Active, désactive ou met à jour le secret TOTP
     */
    updateTOTP(userId, secret, isEnabled) {
        return new Promise((resolve, reject) => {
            this.db.run(
                `UPDATE users SET totp_secret = ?, is_totp_enabled = ? WHERE id = ?`,
                [secret, isEnabled, userId],
                (err) => err ? reject(err) : resolve(true)
            );
        });
    }

    getUserByEmail(email) {
        return new Promise((resolve, reject) => {
            const cleanEmail = email.toLowerCase().trim();
            this.db.get(`SELECT * FROM users WHERE email = ?`, [cleanEmail], (err, row) => err ? reject(err) : resolve(row || null));
        });
    }

    getUserByResetToken(token) {
        return new Promise((resolve, reject) => {
            const now = Date.now();
            this.db.get(`SELECT * FROM users WHERE reset_token = ? AND reset_expires > ?`, [token, now], (err, row) => err ? reject(err) : resolve(row || null));
        });
    }

    setResetToken(userId, token, expiry) {
        return new Promise((resolve, reject) => {
            this.db.run(`UPDATE users SET reset_token = ?, reset_expires = ? WHERE id = ?`, [token, expiry, userId], err => err ? reject(err) : resolve(true));
        });
    }

    clearResetToken(userId) {
        return new Promise((resolve, reject) => {
            this.db.run(`UPDATE users SET reset_token = NULL, reset_expires = NULL WHERE id = ?`, [userId], err => err ? reject(err) : resolve(true));
        });
    }

    /**
     * Sauvegarde le jeton d'activation d'un utilisateur (avec expiration optionnelle)
     */
    setVerificationToken(userId, token, expiry = null) {
        return new Promise((resolve, reject) => {
            this.db.run(`UPDATE users SET verification_token = ?, verification_expires = ? WHERE id = ?`, [token, expiry, userId], err => err ? reject(err) : resolve(true));
        });
    }

    /**
     * Valide l'adresse email si le jeton correspond et n'est pas expiré
     */
    verifyUserEmail(token) {
        return new Promise((resolve, reject) => {
            const now = Date.now();
            // On cherche un jeton valide, dont l'expiration est soit nulle (anciens comptes), soit dans le futur
            this.db.get(`SELECT id, pending_email FROM users WHERE verification_token = ? AND (verification_expires IS NULL OR verification_expires > ?)`, [token, now], (err, row) => {
                if (err) return reject(err);
                if (!row) return resolve(null); // Jeton introuvable ou expiré

                // Si une adresse est en attente, elle remplace l'ancienne. Sinon, c'est juste une validation classique.
                let updateQuery = `UPDATE users SET is_verified = 1, verification_token = NULL, verification_expires = NULL`;
                let updateParams = [];

                if (row.pending_email) {
                    updateQuery += `, email = ?, pending_email = NULL`;
                    updateParams.push(row.pending_email);
                }

                updateQuery += ` WHERE id = ?`;
                updateParams.push(row.id);

                this.db.run(updateQuery, updateParams, err => err ? reject(err) : resolve(row.id));
            });
        });
    }

    /**
     * 🛡️ RBAC : Récupère les permissions d'un utilisateur
     */
    getUserPermissions(userId) {
        return new Promise((resolve, reject) => {
            const query = `
                SELECT r.name as role_name, r.permissions 
                FROM users u 
                JOIN roles r ON u.role_id = r.id 
                WHERE u.id = ?
            `;
            this.db.get(query, [userId], (err, row) => {
                if (err) return reject(err);
                if (!row) return resolve({ role_name: 'freemium', permissions: [] });

                try {
                    row.permissions = JSON.parse(row.permissions);
                } catch (e) {
                    row.permissions = [];
                }
                resolve(row);
            });
        });
    }

    /**
     * 🛡️ ADMIN : Liste les utilisateurs avec masquage des données sensibles
     */
    getUsersListForAdmin() {
        return new Promise((resolve, reject) => {
            const query = `
                SELECT u.id, u.username, u.email, u.phone, u.is_banned, u.created_at, r.name as role_name 
                FROM users u
                JOIN roles r ON u.role_id = r.id
                ORDER BY u.created_at DESC
            `;
            this.db.all(query, [], (err, rows) => {
                if (err) return reject(err);

                // Application du masquage des données
                const maskedUsers = rows.map(user => {
                    // Masquage Email (ex: fr***@gmail.com)
                    if (user.email) {
                        const [name, domain] = user.email.split('@');
                        user.email = name.length > 2 ? `${name.substring(0, 2)}***@${domain}` : `***@${domain}`;
                    }
                    // Masquage Téléphone (ex: +33 6 ** ** ** 12)
                    if (user.phone) {
                        user.phone = user.phone.length > 4 ? `${user.phone.substring(0, 4)} *** *** ${user.phone.slice(-2)}` : '***';
                    }
                    return user;
                });

                resolve(maskedUsers);
            });
        });
    }

    /**
     * 🛡️ ADMIN : Bannir ou débannir un utilisateur
     */
    toggleUserBan(targetUserId, banStatus) {
        return new Promise((resolve, reject) => {
            // On empêche de bannir le Super-Admin (id = 1) par sécurité vitale
            if (targetUserId === 1 || targetUserId === '1') return reject(new Error("Impossible de bannir le Super-Administrateur système."));

            this.db.run(`UPDATE users SET is_banned = ? WHERE id = ?`, [banStatus ? 1 : 0, targetUserId], (err) => {
                if (err) reject(err);
                else resolve(true);
            });
        });
    }

    /**
     * Récupère la liste des bots ignorés par un utilisateur
     */
    getUserBots(userId) {
        return new Promise((resolve, reject) => {
            this.db.get(`SELECT ignored_bots FROM users WHERE id = ?`, [userId], (err, row) => {
                if (err) return reject(err);
                try { resolve(JSON.parse(row.ignored_bots || '[]')); } catch (e) { resolve([]); }
            });
        });
    }

    /**
     * Met à jour la liste des bots
     */
    updateUserBots(userId, botsArray) {
        return new Promise((resolve, reject) => {
            this.db.run(`UPDATE users SET ignored_bots = ? WHERE id = ?`, [JSON.stringify(botsArray), userId], (err) => {
                if (err) reject(err); else resolve(true);
            });
        });
    }

    /**
     * Récupère ou génère la clé sécurisée de l'utilisateur pour les widgets OBS
     */
    async getOrGenerateWidgetKey(userId) {
        let user = await this.get(`SELECT widget_key FROM users WHERE id = ?`, [userId]);

        if (user && user.widget_key) return user.widget_key;

        const crypto = require('crypto');
        const newKey = crypto.randomBytes(24).toString('hex');
        await this.run(`UPDATE users SET widget_key = ? WHERE id = ?`, [newKey, userId]);
        return newKey;
    }

    /**
     * Génère une nouvelle clé (révocation de l'ancienne)
     */
    async regenerateWidgetKey(userId) {
        const crypto = require('crypto');
        const newKey = crypto.randomBytes(24).toString('hex');
        await this.run(`UPDATE users SET widget_key = ? WHERE id = ?`, [newKey, userId]);
        return newKey;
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
            this.db.run(query, [userId, event.platform, event.type, event.username, event.detail_text, event.timestamp], function (err) {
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
            this.db.run(query, [userId, uuid, name.trim(), twitchChannel?.trim() || null, ytPlaylistId?.trim() || null], function (err) {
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
            this.db.run(query, [userId], function (err) {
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

    logStreamMetric(sessionId, platform, gameName, trueViewers, activeChatters, messagesCount, mediaPlayedCount, ignoredChatters = 0, ignoredMessages = 0) {
        return new Promise((resolve, reject) => {
            const query = `
                INSERT INTO stream_metrics_log 
                (session_id, platform, game_name, true_viewer_count, active_chatters_count, messages_count, media_played_count, ignored_chatters_count, ignored_messages_count) 
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            `;
            this.db.run(query, [sessionId, platform, gameName, trueViewers, activeChatters, messagesCount, mediaPlayedCount, ignoredChatters, ignoredMessages], (err) => {
                if (err) reject(err); else resolve();
            });
        });
    }

    getStreamSessions(userId, limit = 20) {
        return new Promise((resolve, reject) => {
            // ⚡ Le sous-sélecteur permet de récupérer tous les jeux uniques joués pendant la session
            const query = `
                SELECT s.*, 
                (SELECT GROUP_CONCAT(game, ' / ') FROM (SELECT DISTINCT game_name as game FROM stream_metrics_log WHERE session_id = s.id AND game_name IS NOT NULL)) as games
                FROM stream_sessions s 
                WHERE s.user_id = ? ORDER BY s.start_time DESC LIMIT ?
            `;
            this.db.all(query, [userId, limit], (err, rows) => {
                if (err) reject(err);
                else resolve(rows || []);
            });
        });
    }

    getSessionMetrics(sessionId) {
        return new Promise((resolve, reject) => {
            const query = `SELECT * FROM stream_metrics_log WHERE session_id = ? ORDER BY timestamp ASC`;
            this.db.all(query, [sessionId], (err, rows) => {
                if (err) reject(err);
                else resolve(rows || []);
            });
        });
    }

    getSessionEvents(sessionId, userId) {
        return new Promise((resolve, reject) => {
            // 1. On récupère les bornes temporelles de la session
            this.db.get(`SELECT start_time, end_time FROM stream_sessions WHERE id = ?`, [sessionId], (err, session) => {
                if (err) return reject(err);
                if (!session) return resolve([]);

                // 2. On convertit en timestamps
                const start = new Date(session.start_time).getTime();
                const end = session.end_time ? new Date(session.end_time).getTime() : Date.now();

                // 3. On extrait tous les événements qui ont eu lieu entre ces deux bornes
                const query = `SELECT * FROM stream_events WHERE user_id = ? AND timestamp >= ? AND timestamp <= ? ORDER BY timestamp ASC`;
                this.db.all(query, [userId, start, end], (err, rows) => {
                    if (err) reject(err);
                    else resolve(rows || []);
                });
            });
        });
    }

    // Récupère les agrégats de toutes les sessions pour le graphique à bulles et le gestionnaire
    getGlobalSessionStats(userId) {
        return new Promise((resolve, reject) => {
            const query = `
                SELECT 
                    s.id,
                    s.start_time,
                    s.end_time,
                    (SELECT GROUP_CONCAT(game, ' / ') FROM (SELECT DISTINCT game_name as game FROM stream_metrics_log WHERE session_id = s.id AND game_name IS NOT NULL)) as games,
                    (SELECT GROUP_CONCAT(plat, ', ') FROM (SELECT DISTINCT platform as plat FROM stream_metrics_log WHERE session_id = s.id AND platform IS NOT NULL)) as platforms,
                    MAX(m.true_viewer_count) as max_viewers,
                    SUM(m.messages_count) as total_messages,
                    AVG(m.active_chatters_count) as avg_chatters
                FROM stream_sessions s
                LEFT JOIN stream_metrics_log m ON m.session_id = s.id
                WHERE s.user_id = ?
                GROUP BY s.id
                ORDER BY s.start_time DESC
            `;
            this.db.all(query, [userId], (err, rows) => {
                if (err) reject(err);
                else resolve(rows || []);
            });
        });
    }

    /**
     * Supprime définitivement une session et ses métriques associées (via CASCADE)
     */
    deleteStreamSession(sessionId, userId) {
        return new Promise((resolve, reject) => {
            const query = `DELETE FROM stream_sessions WHERE id = ? AND user_id = ?`;
            this.db.run(query, [sessionId, userId], (err) => {
                if (err) reject(err);
                else resolve(true);
            });
        });
    }

    // ==========================================================================
    // 🛠️ API GÉNÉRIQUE (Pour les Modules et Plugins autonomes)
    // ==========================================================================

    /**
     * Exécute une requête d'écriture (INSERT, UPDATE, DELETE)
     * @returns {Promise<{lastID: number, changes: number}>}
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
     * Exécute une requête de lecture pour un résultat unique (SELECT)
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
     * Exécute une requête de lecture pour une liste de résultats (SELECT)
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
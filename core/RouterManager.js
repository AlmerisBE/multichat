const express = require('express');
const path = require('path');
const bcrypt = require('bcrypt');
const db = require('./DatabaseManager');
const widgetMediaManager = require('./WidgetMediaManager');

class RouterManager {
    /**
     * @param {Object} context - Contient l'état global et l'instance partagée du PlatformManager
     */
    constructor(context) {
        this.context = context;
        this.router = express.Router();
        
        // Initialisation automatique des routes au montage de la classe
        this._setupRoutes();
    }

    /**
     * Middleware de protection des routes d'administration
     * @private
     */
    _isAuthenticated = (req, res, next) => {
        if (req.session && req.session.userId) {
            return next();
        }
        res.redirect('/login');
    }

    /**
     * Expose le routeur final prêt à être consommé par Express
     */
    getRouter() {
        return this.router;
    }

    /**
     * Câblage de toutes les routes HTTP
     * @private
     */
    _setupRoutes() {
        // ==========================================================================
        // 🌐 ROUTES STATIQUES & INTERFACES GRAPHIQUES
        // ==========================================================================
        
        // Distribution globale et propre des dossiers d'assets de production
        this.router.use('/css', express.static(path.join(__dirname, '../public/css')));
        this.router.use('/js', express.static(path.join(__dirname, '../public/js')));
        this.router.use('/components', express.static(path.join(__dirname, '../public/components')));

        this.router.get('/login', (req, res) => res.sendFile(path.join(__dirname, '../public/login.html')));

        this.router.get('/', this._isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/index.html')));
        this.router.get('/chat', this._isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/chat.html')));
        this.router.get('/users', this._isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/users.html')));
        this.router.get('/activity', this._isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/activity.html')));
        this.router.get('/player-admin', this._isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/player-admin.html')));
        this.router.get('/platforms', this._isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/platforms.html')));

        // ==========================================================================
        // 👤 SERVICES API : AUTHENTIFICATION & SESSIONS SECURISEES
        // ==========================================================================

        this.router.post('/api/auth/register', async (req, res) => {
            const { username, password } = req.body;
            try {
                const saltRounds = 12;
                const hash = await bcrypt.hash(password, saltRounds);
                await db.createUser(username, hash);
                res.json({ success: true, message: "Utilisateur créé avec succès." });
            } catch (err) {
                res.status(400).json({ error: "Nom d'utilisateur déjà pris ou invalide." });
            }
        });

        this.router.post('/api/auth/login', async (req, res) => {
            const { username, password, remember } = req.body;
            try {
                const user = await db.getUserByUsername(username);

                if (user && await bcrypt.compare(password, user.password_hash)) {
                    req.session.userId = user.id;
                    req.session.username = user.username;

                    if (remember) {
                        req.session.cookie.maxAge = 30 * 24 * 60 * 60 * 1000;
                    } else {
                        req.session.cookie.expires = false;
                    }

                    req.session.save(async (err) => {
                        if (err) {
                            console.error("[Auth] Échec de sauvegarde physique de la session :", err.message);
                            return res.status(500).json({ error: "Erreur de persistance de session." });
                        }

                        // Appel au contexte injecté pour réveiller les plateformes
                        const operational = await this.context.platforms.initializeUserSession(user.id);

                        if (!operational) {
                            console.warn(`[Auth] Utilisateur ${username} connecté, mais aucune plateforme n'est configurée.`);
                        }

                        return res.json({ success: true });
                    });
                    
                    return; 
                }
                
                res.status(401).json({ error: "Identifiants ou mot de passe incorrects." });
            } catch (err) {
                res.status(500).json({ error: "Erreur serveur lors de la connexion : " + err.message });
            }
        });

        this.router.post('/api/auth/logout', (req, res) => {
            req.session.destroy((err) => {
                if (err) return res.status(500).send("Impossible de rompre la session.");
                res.clearCookie('connect.sid');
                res.json({ success: true });
            });
        });

        // ==========================================================================
        // 🎛️ SERVICES API : CONTROLE DES FLUX ET COMPOSANTS MATERIELS
        // ==========================================================================

        // ==========================================================================
        // 🎛️ SERVICES API : CONTROLE DES FLUX ET COMPOSANTS MATERIELS
        // ==========================================================================

        this.router.post('/api/onair/toggle', this._isAuthenticated, (req, res) => { 
            const userId = req.session.userId;
            const currentState = this.context.onAirManager.getState(userId);
            
            // ⚡ Utilisation de la nouvelle instance
            this.context.onAirManager.toggleState(userId, !currentState); 
            res.json({ success: true, isOnAir: this.context.onAirManager.getState(userId) }); 
        });

        this.router.post('/api/platforms/toggle', this._isAuthenticated, async (req, res) => {
            const { platform, enabled } = req.body;
            try {
                await db.updatePlatformStatus(req.session.userId, platform, enabled ? 1 : 0);
                res.json({ success: true, platform, enabled });
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        });

        this.router.get('/api/platforms/status/:platform', this._isAuthenticated, async (req, res) => {
            const platformName = req.params.platform;
            try {
                const row = await db.getPlatformOAuthConfig(req.session.userId, platformName);
                res.json({
                    hasTokens: row ? row.tokens_json !== null : false,
                    isEnabled: row ? row.is_enabled === 1 : false
                });
            } catch (err) {
                console.error(`[RouterManager] Échec statut plateforme ${platformName} :`, err.message);
                res.status(500).json({ error: "Erreur lors de la récupération du statut matériel." });
            }
        });

        this.router.get('/api/platforms/auth-url/:platform', this._isAuthenticated, (req, res) => {
            const platformName = req.params.platform;
            const userId = req.session.userId;
            
            const platformInstance = this.context.platforms.getPlatformInstance(userId, platformName) 
                                  || this.context.platforms.masterInstances.get(platformName);

            if (!platformInstance || !platformInstance.oauthManager) {
                return res.status(404).json({ error: `Le module [${platformName.toUpperCase()}] n'est pas instancié.` });
            }

            const authUrl = platformInstance.oauthManager.getAuthUrl();
            if (authUrl) {
                res.redirect(authUrl); 
            } else {
                res.status(500).json({ error: "Impossible de générer le jeton." });
            }
        });

        // ==========================================================================
        // 🎬 SERVICES API : WIDGETS OBS ET REGIES
        // ==========================================================================

        this.router.get('/api/players', this._isAuthenticated, async (req, res) => {
            try {
                const configs = await db.getPlayerConfigsByUser(req.session.userId);
                res.json(configs);
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        });

        this.router.post('/api/players', this._isAuthenticated, async (req, res) => {
            const { name, twitchChannel, youtubePlaylistId } = req.body;
            if (!name) return res.status(400).json({ error: "Le nom de la configuration est obligatoire." });

            try {
                const result = await db.createPlayerConfig(req.session.userId, name, twitchChannel, youtubePlaylistId);
                res.json({ success: true, ...result });
            } catch (err) {
                if (err.message.includes('UNIQUE constraint failed')) {
                    res.status(400).json({ error: "Vous possédez déjà une configuration portant ce nom." });
                } else {
                    res.status(500).json({ error: "Erreur lors de la création de la configuration." });
                }
            }
        });

        this.router.delete('/api/players/:id', this._isAuthenticated, async (req, res) => {
            try {
                await db.deletePlayerConfig(req.session.userId, req.params.id);
                res.json({ success: true });
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        });

        // 🔓 ROUTES PUBLIQUES DÉCOUPLÉES POUR OBS
        this.router.get('/widget/player/:uuid', async (req, res) => {
            try {
                const config = await db.getPlayerConfigByUuid(req.params.uuid);
                if (!config) return res.status(404).send("Configuration de player introuvable ou invalide.");
                res.sendFile(path.join(__dirname, '../public/player.html'));
            } catch (err) {
                res.status(500).send("Erreur serveur.");
            }
        });
        
        this.router.get('/api/widget/media/:uuid', async (req, res) => {
            try {
                const config = await db.getPlayerConfigByUuid(req.params.uuid);
                if (!config) return res.status(404).json({ error: "Invalide" });

                const media = await widgetMediaManager.fetchMediaForConfig(config);
                res.json(media);
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        });
    }
}

module.exports = RouterManager;
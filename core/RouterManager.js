const express = require('express');
const path = require('path');
const bcrypt = require('bcrypt');
const db = require('./DatabaseManager');
const widgetMediaManager = require('./WidgetMediaManager');

/**
 * Encapsule toutes les routes de l'application
 * @param {Object} context - Contient l'état global et l'instance partagée du PlatformManager
 */
function createRouter(context) {
    const router = express.Router();

    function isAuthenticated(req, res, next) {
        if (req.session && req.session.userId) {
            return next();
        }
        res.redirect('/login');
    }

// ==========================================================================
    // 🌐 ROUTES STATIQUES & INTERFACES GRAPHIQUES
    // ==========================================================================
    
    // Distribution globale et propre des dossiers d'assets de production
    router.use('/css', express.static(path.join(__dirname, '../public/css')));
    router.use('/js', express.static(path.join(__dirname, '../public/js')));
    router.use('/components', express.static(path.join(__dirname, '../public/components')));

    router.get('/login', (req, res) => res.sendFile(path.join(__dirname, '../public/login.html')));

    router.get('/', isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/index.html')));
    router.get('/chat', isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/chat.html')));
    router.get('/users', isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/users.html')));
    router.get('/activity', isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/activity.html')));
    router.get('/player-admin', isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/player-admin.html')));

    // ==========================================================================
    // 👤 SERVICES API : AUTHENTIFICATION & SESSIONS SECURISEES
    // ==========================================================================

    router.post('/api/auth/register', async (req, res) => {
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

    router.post('/api/auth/login', async (req, res) => {
        const { username, password, remember } = req.body;
        try {
            const user = await db.getUserByUsername(username);

            if (user && await bcrypt.compare(password, user.password_hash)) {
                req.session.userId = user.id;
                req.session.username = user.username;

                // ⚡ DYNAMISATION DE LA DURÉE DE SESSION
                if (remember) {
                    // Si coché : Session persistante pendant 30 jours
                    req.session.cookie.maxAge = 30 * 24 * 60 * 60 * 1000;
                } else {
                    // Si décoché : "Session Cookie" (Expire dès la fermeture du navigateur)
                    req.session.cookie.expires = false;
                }

                // 🔒 CRITIQUE : On force l'écriture immédiate et physique de la session
                req.session.save(async (err) => {
                    if (err) {
                        console.error("[Auth] Échec de sauvegarde physique de la session :", err.message);
                        return res.status(500).json({ error: "Erreur de persistance de session." });
                    }

                    // On n'allume les moteurs qu'une fois la session verrouillée
                    const operational = await context.platforms.initializeUserSession(user.id);

                    if (!operational) {
                        console.warn(`[Auth] Utilisateur ${username} connecté, mais aucune plateforme n'est configurée.`);
                    }

                    return res.json({ success: true });
                });
                
                return; // On stoppe l'exécution ici pour laisser le callback de req.session.save répondre
            }
            
            res.status(401).json({ error: "Identifiants ou mot de passe incorrects." });
        } catch (err) {
            res.status(500).json({ error: "Erreur serveur lors de la connexion : " + err.message });
        }
    });

    router.post('/api/auth/logout', (req, res) => {
        req.session.destroy((err) => {
            if (err) return res.status(500).send("Impossible de rompre la session.");
            res.clearCookie('connect.sid');
            res.json({ success: true });
        });
    });

    // ==========================================================================
    // 🎛️ SERVICES API : CONTROLE DES FLUX ET COMPOSANTS MATERIELS
    // ==========================================================================

    router.post('/api/onair/toggle', isAuthenticated, (req, res) => { 
        const userId = req.session.userId;
        context.changeGlobalOnAirState(userId, !context.getOnAirState(userId)); 
        res.json({ success: true, isOnAir: context.getOnAirState(userId) }); 
    });

    router.post('/api/platforms/toggle', isAuthenticated, async (req, res) => {
        const { platform, enabled } = req.body;
        try {
            await db.updatePlatformStatus(req.session.userId, platform, enabled ? 1 : 0);
            res.json({ success: true, platform, enabled });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // 📄 AJOUT ROUTE INTERFACE : Page de configuration des plateformes
    router.get('/platforms', isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/platforms.html')));

    // 🔑 API : Récupérer le statut OAuth et RGPD d'un utilisateur pour une plateforme
    router.get('/api/platforms/status/:platform', isAuthenticated, async (req, res) => {
        const platformName = req.params.platform;
        try {
            // Utilisation de la méthode isolée sans violer le scope de la classe DatabaseManager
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

    // 🔑 API RECTIFIÉE : Générer dynamiquement l'URL OAuth externe correspondante
    router.get('/api/platforms/auth-url/:platform', isAuthenticated, (req, res) => {
        const platformName = req.params.platform;
        const userId = req.session.userId;
        
        // ⚡ On cherche d'abord la machine de l'utilisateur, sinon on prend le maître OAuth global
        const platformInstance = context.platforms.getPlatformInstance(userId, platformName) 
                              || context.platforms.masterInstances.get(platformName);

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

    // Lister les configurations de l'utilisateur
    router.get('/api/players', isAuthenticated, async (req, res) => {
        try {
            const configs = await db.getPlayerConfigsByUser(req.session.userId);
            res.json(configs);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // Créer une nouvelle configuration (Gère l'erreur de doublon)
    router.post('/api/players', isAuthenticated, async (req, res) => {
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

    // 🔓 ROUTE PUBLIQUE ACCESSIBLE PAR OBS VIA UUID
    router.get('/widget/player/:uuid', async (req, res) => {
        try {
            const config = await db.getPlayerConfigByUuid(req.params.uuid);
            if (!config) return res.status(404).send("Configuration de player introuvable ou invalide.");
            
            // On renvoie le fichier HTML du lecteur
            res.sendFile(path.join(__dirname, '../public/player.html'));
        } catch (err) {
            res.status(500).send("Erreur serveur.");
        }
    });
    
    // 🔓 ROUTE D'API PUBLIQUE : Récupération des vrais médias pour le lecteur OBS
    router.get('/api/widget/media/:uuid', async (req, res) => {
        try {
            const config = await db.getPlayerConfigByUuid(req.params.uuid);
            if (!config) return res.status(404).json({ error: "Invalide" });

            // ⚡ Le Routeur délègue la tâche lourde à la classe spécialisée
            const media = await widgetMediaManager.fetchMediaForConfig(config);
            
            res.json(media);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // Supprimer une configuration
    router.delete('/api/players/:id', isAuthenticated, async (req, res) => {
        try {
            await db.deletePlayerConfig(req.session.userId, req.params.id);
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    return router;
}

module.exports = createRouter;
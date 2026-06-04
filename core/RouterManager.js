const express = require('express');
const path = require('path');
const bcrypt = require('bcrypt');
const db = require('./DatabaseManager');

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
    router.use('/css', express.static(path.join(__dirname, '../public/css')));
    router.use('/js/AppCore.js', express.static(path.join(__dirname, '../public/js/AppCore.js')));

    router.get('/login', (req, res) => res.sendFile(path.join(__dirname, '../public/login.html')));

    router.get('/', isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/index.html')));
    router.get('/chat', isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/chat.html')));
    router.get('/users', isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/users.html')));
    router.get('/activity', isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/activity.html')));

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
        const { username, password } = req.body;
        try {
            const user = await db.getUserByUsername(username);

            if (user && await bcrypt.compare(password, user.password_hash)) {
                req.session.userId = user.id;
                req.session.username = user.username;

                // 🔌 ALLUMAGE DYNAMIQUE : Chargement des tokens spécifiques de l'utilisateur
                const operational = await context.platforms.initializeUserSession(user.id);

                if (!operational) {
                    console.warn(`[Auth] Utilisateur ${username} connecté, mais aucune plateforme n'est configurée.`);
                }

                return res.json({ success: true });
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
        context.changeGlobalOnAirState(!context.getOnAirState()); 
        res.json({ success: true, isOnAir: context.getOnAirState() }); 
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

    return router;
}

module.exports = createRouter;
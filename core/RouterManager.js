const express = require('express');
const path = require('path');
const bcrypt = require('bcrypt');
const db = require('./DatabaseManager');

/**
 * Encapsule toutes les routes de l'application
 * @param {Object} context - Objet contenant l'état général et les contrôleurs du serveur
 */
function createRouter(context) {
    const router = express.Router();

    // Middleware de protection des routes (Règles RGPD)
    function isAuthenticated(req, res, next) {
        if (req.session && req.session.userId) {
            return next();
        }
        res.redirect('/login');
    }

    // ==========================================================================
    // 🌐 ROUTES STATIQUES & INTERFACES GRAPHIQUES
    // ==========================================================================
    
    // Les assets publics restent accessibles librement
    router.use('/css', express.static(path.join(__dirname, '../public/css')));
    router.use('/js/AppCore.js', express.static(path.join(__dirname, '../public/js/AppCore.js')));

    // La page de login est publique
    router.get('/login', (req, res) => res.sendFile(path.join(__dirname, '../public/login.html')));

    // 🔒 TOUTES les autres pages requièrent une session active
    router.get('/', isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/index.html')));
    router.get('/chat', isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/chat.html')));
    router.get('/users', isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/users.html')));
    router.get('/activity', isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/activity.html')));

    // ==========================================================================
    // 👤 SERVICES API : AUTHENTIFICATION & SESSIONS SECURISEES
    // ==========================================================================

    // Inscription (Sécurisation forte via bcrypt)
    router.post('/api/auth/register', async (req, res) => {
        const { username, password } = req.body;
        try {
            const saltRounds = 12;
            const hash = await bcrypt.hash(password, saltRounds);
            
            await db.createUser(username, hash);
            res.json({ success: true, message: "Utilisateur créé." });
        } catch (err) {
            res.status(400).json({ error: "Nom d'utilisateur déjà pris ou invalide." });
        }
    });

// Connexion
router.post('/api/auth/login', async (req, res) => {
    const { username, password } = req.body;
    const user = await db.getUserByUsername(username);

    if (user && await bcrypt.compare(password, user.password_hash)) {
        req.session.userId = user.id;
        req.session.username = user.username;

        // 🔌 ALLUMAGE DES MOTEURS : On réveille les connexions réseau spécifiques de cet utilisateur
        // L'instance globale 'platforms' va charger ses jetons SQLite à la volée.
        await platforms.initializeUserSession(user.id);

        return res.json({ success: true });
    }
    
    res.status(401).json({ error: "Identifiants incorrects." });
});

    // Déconnexion (Logout / Nettoyage RGPD)
    router.post('/api/auth/logout', (req, res) => {
        req.session.destroy((err) => {
            if (err) return res.status(500).send("Impossible de se déconnecter.");
            res.clearCookie('connect.sid');
            res.json({ success: true });
        });
    });

    // ==========================================================================
    // 🎛️ SERVICES API : CONTROLE DES FLUX ET COMPOSANTS MATERIELS
    // ==========================================================================

    // Interrupteur manuel On/Off Air depuis l'UI
    router.post('/api/onair/toggle', isAuthenticated, (req, res) => { 
        context.changeGlobalOnAirState(!context.getOnAirState()); 
        res.json({ success: true, isOnAir: context.getOnAirState() }); 
    });

    // Activer/Désactiver logiciellement l'écoute d'une plateforme (RGPD Compliance)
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
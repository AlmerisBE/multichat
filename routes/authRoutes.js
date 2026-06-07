const bcrypt = require('bcrypt');
const db = require('../core/DatabaseManager');
const Logger = require('../core/utils/Logger');

module.exports = (router, context, isAuthenticated) => {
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
                req.session.cookie.maxAge = remember ? 30 * 24 * 60 * 60 * 1000 : null;
                req.session.cookie.expires = remember ? undefined : false;

                req.session.save(async (err) => {
                    if (err) return res.status(500).json({ error: "Erreur de persistance de session." });
                    
                    const operational = await context.platforms.initializeUserSession(user.id);
                    if (!operational) console.warn(`[Auth] Utilisateur ${username} connecté, mais aucune plateforme active.`);
                    
                    return res.json({ success: true });
                });
                return; 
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
};
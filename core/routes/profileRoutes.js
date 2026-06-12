const bcrypt = require('bcrypt');
const db = require('../database/DatabaseManager');

module.exports = (router, context, isAuthenticated) => {
    // 1. Lire le profil
    router.get('/api/profile', isAuthenticated, async (req, res) => {
        try { res.json(await db.getUserProfile(req.session.userId)); } 
        catch (e) { res.status(500).json({ error: e.message }); }
    });

    // 2. Mettre à jour les infos
    router.put('/api/profile', isAuthenticated, async (req, res) => {
        try {
            await db.updateUserProfile(req.session.userId, req.body);
            res.json({ success: true });
        } catch (e) { res.status(500).json({ error: e.message }); }
    });

    // 3. Mettre à jour le mot de passe
    router.put('/api/profile/password', isAuthenticated, async (req, res) => {
        try {
            const user = await db.getUserByIdForAuth(req.session.userId);
            // Vérification de l'ancien mot de passe
            const match = await bcrypt.compare(req.body.currentPassword, user.password_hash);
            if (!match) return res.status(401).json({ error: "Mot de passe actuel incorrect." });
            
            // Hachage et sauvegarde du nouveau
            const newHash = await bcrypt.hash(req.body.newPassword, 12);
            await db.updateUserPassword(req.session.userId, newHash);
            res.json({ success: true });
        } catch (e) { res.status(500).json({ error: e.message }); }
    });
};
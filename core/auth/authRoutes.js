const bcrypt = require('bcrypt');
const db = require('../database/DatabaseManager');

module.exports = (router, context, isAuthenticated) => {
    router.post('/api/auth/register', async (req, res) => {
        try { res.json({ success: true, message: "OK", id: await db.createUser(req.body.username, await bcrypt.hash(req.body.password, 12)) }); } 
        catch (e) { res.status(400).json({ error: "Invalide." }); }
    });

    router.post('/api/auth/login', async (req, res) => {
        try {
            const user = await db.getUserByUsername(req.body.username);
            if (user && await bcrypt.compare(req.body.password, user.password_hash)) {
                req.session.userId = user.id;
                req.session.cookie.maxAge = req.body.remember ? 30 * 24 * 60 * 60 * 1000 : null;
                req.session.save(async () => {
                    await context.platforms.initializeUserSession(user.id);
                    res.json({ success: true });
                });
                return;
            }
            res.status(401).json({ error: "Identifiants incorrects." });
        } catch (e) { res.status(500).json({ error: e.message }); }
    });

    router.post('/api/auth/logout', (req, res) => {
        req.session.destroy(() => { res.clearCookie('connect.sid'); res.json({ success: true }); });
    });
};
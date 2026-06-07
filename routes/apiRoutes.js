const db = require('../core/DatabaseManager');

module.exports = (router, context, isAuthenticated) => {
    router.post('/api/onair/toggle', isAuthenticated, (req, res) => { 
        const userId = req.session.userId;
        const currentState = context.onAirManager.getState(userId);
        context.onAirManager.toggleState(userId, !currentState); 
        res.json({ success: true, isOnAir: context.onAirManager.getState(userId) }); 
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

    router.get('/api/platforms/status/:platform', isAuthenticated, async (req, res) => {
        const platformName = req.params.platform;
        try {
            const row = await db.getPlatformOAuthConfig(req.session.userId, platformName);
            res.json({ hasTokens: row ? row.tokens_json !== null : false, isEnabled: row ? row.is_enabled === 1 : false });
        } catch (err) {
            res.status(500).json({ error: "Erreur lors de la récupération du statut matériel." });
        }
    });

    router.get('/api/platforms/auth-url/:platform', isAuthenticated, (req, res) => {
        const platformName = req.params.platform;
        const userId = req.session.userId;
        const platformInstance = context.platforms.getPlatformInstance(userId, platformName) 
                              || context.platforms.masterInstances.get(platformName);

        if (!platformInstance || !platformInstance.oauthManager) {
            return res.status(404).json({ error: `Le module [${platformName.toUpperCase()}] n'est pas instancié.` });
        }

        const authUrl = platformInstance.oauthManager.getAuthUrl();
        if (authUrl) res.redirect(authUrl); 
        else res.status(500).json({ error: "Impossible de générer le jeton." });
    });

    router.get('/api/players', isAuthenticated, async (req, res) => {
        try {
            const configs = await db.getPlayerConfigsByUser(req.session.userId);
            res.json(configs);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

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

    router.delete('/api/players/:id', isAuthenticated, async (req, res) => {
        try {
            await db.deletePlayerConfig(req.session.userId, req.params.id);
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });
};
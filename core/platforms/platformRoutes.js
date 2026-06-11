const db = require('../database/DatabaseManager');

module.exports = (router, context, isAuthenticated) => {
    router.post('/api/onair/toggle', isAuthenticated, (req, res) => { 
        const state = context.onAirManager.getState(req.session.userId);
        
        // On demande la bascule...
        context.onAirManager.toggleState(req.session.userId, !state); 
        
        // On récupère l'état final validé par le système !
        const finalState = context.onAirManager.getState(req.session.userId);
        res.json({ success: true, isOnAir: finalState }); 
    });

    router.post('/api/platforms/toggle', isAuthenticated, async (req, res) => {
        await db.updatePlatformStatus(req.session.userId, req.body.platform, req.body.enabled ? 1 : 0);
        res.json({ success: true });
    });

    router.get('/api/platforms/status/:platform', isAuthenticated, async (req, res) => {
        const row = await db.getPlatformOAuthConfig(req.session.userId, req.params.platform);
        res.json({ hasTokens: !!row?.tokens_json, isEnabled: row?.is_enabled === 1 });
    });

    router.get('/api/platforms/auth-url/:platform', isAuthenticated, (req, res) => {
        const inst = context.platforms.masterInstances.get(req.params.platform);
        if (inst) res.redirect(inst.oauthManager.getAuthUrl()); 
        else res.status(404).json({ error: "Invalide" });
    });

    router.delete('/api/platforms/:platform', isAuthenticated, async (req, res) => {
        try {
            const platform = req.params.platform;
            const userId = req.session.userId;
            
            // 1. Suppression en base de données
            await db.deleteTokens(userId, platform);
            
            // 2. Extinction de la machine en RAM
            const inst = context.platforms.masterInstances.get(platform);
            if (inst) inst.emit('oauth_force_disconnect', userId);
            
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });
};
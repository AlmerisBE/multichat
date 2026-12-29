const PlatformRepository = require('../../../core/platforms/classes/PlatformRepository');

class PlatformController {
    constructor(context) {
        this.context = context;
        this.platformRepo = new PlatformRepository(context.db);
    }

    getManifest(req, res) {
        const manifest = {};
        for (const [name, instance] of this.context.platforms.masterInstances.entries()) {
            manifest[name] = instance.getManifest();
        }
        res.json(manifest);
    }

    toggleOnAir(req, res) {
        const state = this.context.onAirManager.getState(req.session.userId);
        this.context.onAirManager.toggleState(req.session.userId, !state);
        const finalState = this.context.onAirManager.getState(req.session.userId);
        res.json({ success: true, isOnAir: finalState });
    }

    async togglePlatform(req, res) {
        try {
            await this.platformRepo.updatePlatformStatus(req.session.userId, req.body.platform, req.body.enabled ? 1 : 0);
            res.json({ success: true });
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    async getPlatformStatus(req, res) {
        try {
            const row = await this.platformRepo.getPlatformOAuthConfig(req.session.userId, req.params.platform);
            res.json({ hasTokens: !!row?.tokens_json, isEnabled: row?.is_enabled === 1 });
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    getAuthUrl(req, res) {
        const inst = this.context.platforms.masterInstances.get(req.params.platform);
        if (inst) {
            const state = typeof inst.oauthManager.generateOAuthState === 'function'
                ? inst.oauthManager.generateOAuthState(req)
                : undefined;
            res.redirect(state !== undefined ? inst.oauthManager.getAuthUrl(state) : inst.oauthManager.getAuthUrl());
        } else {
            res.status(404).json({ error: "Invalide" });
        }
    }

    async deletePlatform(req, res) {
        try {
            const platform = req.params.platform;
            const userId = req.session.userId;

            await this.platformRepo.deleteTokens(userId, platform);

            const inst = this.context.platforms.masterInstances.get(platform);
            if (inst) inst.emit('oauth_force_disconnect', userId);

            res.json({ success: true });
        } catch (err) { res.status(500).json({ error: err.message }); }
    }
}

module.exports = PlatformController;
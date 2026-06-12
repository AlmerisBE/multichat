const BasePlugin = require('../../core/plugins/BasePlugin');
const express = require('express');
const path = require('path');
const requirePermission = require('../../core/auth/rbac'); // ⚡ NOUVEAU

class PlayerPlugin extends BasePlugin {
    registerRoutes(router, isAuthenticated) {
        router.use('/assets/player', express.static(path.join(__dirname, 'public')));
        
        // --- 🔒 API Admin & Vue (PROTÉGÉES) ---
        router.get('/player-admin', isAuthenticated, requirePermission('basic_features'), (req, res) => res.sendFile(path.join(__dirname, 'public/player-admin.html')));
        router.get('/api/players', isAuthenticated, requirePermission('basic_features'), async (req, res) => res.json(await this.context.db.getPlayerConfigsByUser(req.session.userId)));
        router.post('/api/players', isAuthenticated, requirePermission('basic_features'), async (req, res) => {
            try { res.json({ success: true, ...await this.context.db.createPlayerConfig(req.session.userId, req.body.name, req.body.twitchChannel, req.body.youtubePlaylistId) }); }
            catch (err) { res.status(err.message.includes('UNIQUE') ? 400 : 500).json({ error: err.message }); }
        });
        router.delete('/api/players/:id', isAuthenticated, requirePermission('basic_features'), async (req, res) => {
            await this.context.db.deletePlayerConfig(req.session.userId, req.params.id);
            res.json({ success: true });
        });

        // --- 🌐 OBS Public Routes (LAISSÉES OUVERTES) ---
        router.get('/widget/player/:uuid', async (req, res) => {
            const config = await this.context.db.getPlayerConfigByUuid(req.params.uuid);
            if (!config) return res.status(404).send("Invalide.");
            res.sendFile(path.join(__dirname, 'public/player.html'));
        });

        router.get('/api/widget/media/:uuid', async (req, res) => {
            const config = await this.context.db.getPlayerConfigByUuid(req.params.uuid);
            if (!config) return res.status(404).json({ error: "Invalide" });
            res.json(await this._fetchMedia(config));
        });

        router.post('/api/widget/track/:uuid', async (req, res) => {
            const config = await this.context.db.getPlayerConfigByUuid(req.params.uuid);
            if (config) {
                this.context.eventBus.emit('mediaPlayed', { 
                    userId: config.user_id, 
                    platform: req.body.platform 
                });
                res.json({ success: true });
            } else {
                res.status(404).json({ error: "Invalide" });
            }
        });
    }

    async _fetchMedia(config) {
        const userId = config.user_id;
        await this.context.platforms.initializeUserSession(userId);

        let twitchClips = [];
        let youtubeVideos = [];

        const userPlatforms = this.context.platforms.userPlatforms.get(userId);
        if (userPlatforms) {
            for (const [platformName, instance] of userPlatforms.entries()) {
                try {
                    const media = await instance.getMedia(config);
                    if (platformName === 'twitch') twitchClips = media;
                    if (platformName === 'youtube') youtubeVideos = media;
                } catch (e) {
                    console.error(`[PlayerPlugin] Erreur média sur ${platformName}:`, e.message);
                }
            }
        }

        return { twitchClips, youtubeVideos };
    }

    getManifest() {
        return {
            id: 'player-admin',
            name: 'Régie OBS',
            icon: '🎬',
            path: '/player-admin',
            description: 'Configurez vos sources médias (Twitch, YouTube) et générez les liens de vos widgets automatiques pour OBS Studio.',
            actionText: 'Gérer la régie',
            requiredPermission: 'basic_features'
        };
    }
}
module.exports = PlayerPlugin;
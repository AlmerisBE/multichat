const BasePlugin = require('../../core/plugins/BasePlugin');
const express = require('express');
const path = require('path');

class PlayerPlugin extends BasePlugin {
    registerRoutes(router, isAuthenticated) {
        router.use('/assets/player', express.static(path.join(__dirname, 'public')));
        
        // --- API Admin & Vue ---
        router.get('/player-admin', isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, 'public/player-admin.html')));
        router.get('/api/players', isAuthenticated, async (req, res) => res.json(await this.context.db.getPlayerConfigsByUser(req.session.userId)));
        router.post('/api/players', isAuthenticated, async (req, res) => {
            try { res.json({ success: true, ...await this.context.db.createPlayerConfig(req.session.userId, req.body.name, req.body.twitchChannel, req.body.youtubePlaylistId) }); }
            catch (err) { res.status(err.message.includes('UNIQUE') ? 400 : 500).json({ error: err.message }); }
        });
        router.delete('/api/players/:id', isAuthenticated, async (req, res) => {
            await this.context.db.deletePlayerConfig(req.session.userId, req.params.id);
            res.json({ success: true });
        });

        // --- OBS Public Routes ---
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
                // On passe le nom de la plateforme dans le payload du Bus Global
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
        
        // ⚡ On s'assure que les plateformes de l'utilisateur sont allumées en RAM
        await this.context.platforms.initializeUserSession(userId);

        let twitchClips = [];
        let youtubeVideos = [];

        // ⚡ BOUCLE AGNOSTIQUE : Le plugin interroge aveuglément les plateformes connectées
        const userPlatforms = this.context.platforms.userPlatforms.get(userId);
        if (userPlatforms) {
            for (const [platformName, instance] of userPlatforms.entries()) {
                try {
                    const media = await instance.getMedia(config);
                    
                    // On trie grossièrement pour la rétrocompatibilité Front-end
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
            actionText: 'Gérer la régie'
        };
    }
}
module.exports = PlayerPlugin;
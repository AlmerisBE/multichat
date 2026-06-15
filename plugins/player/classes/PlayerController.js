class PlayerController {
    // ⚡ On injecte le dispatcher dans le constructeur
    constructor(context, dispatcher) {
        this.context = context;
        this.db = context.db;
        this.dispatcher = dispatcher;
    }

    async getPlayers(req, res) {
        try { res.json(await this.db.getPlayerConfigsByUser(req.session.userId)); }
        catch (err) { res.status(500).json({ error: err.message }); }
    }

    async createPlayer(req, res) {
        try { 
            const result = await this.db.createPlayerConfig(req.session.userId, req.body.name, req.body.twitchChannel, req.body.youtubePlaylistId);
            res.json({ success: true, ...result }); 
        } catch (err) { 
            res.status(err.message.includes('UNIQUE') ? 400 : 500).json({ error: err.message }); 
        }
    }

    async deletePlayer(req, res) {
        try {
            await this.db.deletePlayerConfig(req.session.userId, req.params.id);
            res.json({ success: true });
        } catch (err) { res.status(500).json({ error: err.message }); }
    }

    async getWidgetMedia(req, res) {
        try {
            const config = await this.db.getPlayerConfigByUuid(req.params.uuid);
            if (!config) return res.status(404).json({ error: "Invalide" });
            res.json(await this._fetchMedia(config));
        } catch (err) { res.status(500).json({ error: err.message }); }
    }

    async trackMedia(req, res) {
        try {
            const config = await this.db.getPlayerConfigByUuid(req.params.uuid);
            if (config) {
                // ⚡ Délégation propre de l'événementiel au Dispatcher
                this.dispatcher.dispatchMediaPlayed(config.user_id, req.body.platform);
                res.json({ success: true });
            } else {
                res.status(404).json({ error: "Invalide" });
            }
        } catch (err) { res.status(500).json({ error: err.message }); }
    }

    // Extraction agnostique déplacée du Plugin vers le Controller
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
                    console.error(`[PlayerController] Erreur média sur ${platformName}:`, e.message);
                }
            }
        }

        return { twitchClips, youtubeVideos };
    }
}

module.exports = PlayerController;
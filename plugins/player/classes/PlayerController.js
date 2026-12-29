const PlayerRepository = require('./PlayerRepository');

class PlayerController {
    constructor(context, dispatcher) {
        this.context = context;
        this.playerRepo = new PlayerRepository(context.db);
        this.dispatcher = dispatcher;
    }

    async getPlayers(req, res) {
        try { res.json(await this.playerRepo.getPlayerConfigsByUser(req.session.userId)); }
        catch (err) { res.status(500).json({ error: err.message }); }
    }

    async createPlayer(req, res) {
        try {
            const result = await this.playerRepo.createPlayerConfig(req.session.userId, req.body.name, req.body.twitchChannel, req.body.youtubePlaylistId);
            res.json({ success: true, ...result });
        } catch (err) {
            res.status(err.message.includes('UNIQUE') ? 400 : 500).json({ error: err.message });
        }
    }

    async deletePlayer(req, res) {
        try {
            await this.playerRepo.deletePlayerConfig(req.session.userId, req.params.id);
            res.json({ success: true });
        } catch (err) { res.status(500).json({ error: err.message }); }
    }

    async getWidgetMedia(req, res) {
        try {
            const config = await this.playerRepo.getPlayerConfigByUuid(req.params.uuid);
            if (!config) return res.status(404).json({ error: "Invalide" });
            res.json(await this._fetchMedia(config));
        } catch (err) { res.status(500).json({ error: err.message }); }
    }

    async trackMedia(req, res) {
        try {
            const config = await this.playerRepo.getPlayerConfigByUuid(req.params.uuid);
            if (config) {
                this.dispatcher.dispatchMediaPlayed(config.user_id, req.body.platform);
                res.json({ success: true });
            } else {
                res.status(404).json({ error: "Invalide" });
            }
        } catch (err) { res.status(500).json({ error: err.message }); }
    }

    async _fetchMedia(config) {
        const userId = config.user_id;
        await this.context.platforms.initializeUserSession(userId);

        let twitchClips = [];
        let youtubeVideos = [];

        const userPlatforms = this.context.platforms.userPlatforms.get(userId);
        if (userPlatforms) {
            await Promise.all(
                Array.from(userPlatforms.entries()).map(async ([platformName, instance]) => {
                    try {
                        const media = await instance.getMedia(config);
                        if (platformName === 'twitch') twitchClips = media;
                        if (platformName === 'youtube') youtubeVideos = media;
                    } catch (e) {
                        console.error(`[PlayerController] Erreur média sur ${platformName}:`, e.message);
                    }
                })
            );
        }

        return { twitchClips, youtubeVideos };
    }
}

module.exports = PlayerController;
const PlayerRepository = require('./PlayerRepository');
const TwitchPlatform = require('../../../platforms/twitch/TwitchPlatform');
const YouTubePlatform = require('../../../platforms/youtube/YouTubePlatform');

const ALLOWED_MEDIA_PLATFORMS = new Set(['twitch', 'youtube']);
const TRACK_COOLDOWN_MS = 1500;

class PlayerController {
    constructor(context, dispatcher) {
        this.context = context;
        this.playerRepo = new PlayerRepository(context.db);
        this.dispatcher = dispatcher;
        this.lastTrackTimestamps = new Map();
    }

    async authorizeWidgetRequest(req, res, config, asJson = true) {
        if (!config || !config.user_id || !this.context?.db || typeof this.context.db.get !== 'function') {
            return true;
        }

        const owner = await this.context.db.get(
            `SELECT is_banned, widget_key FROM users WHERE id = ?`,
            [config.user_id]
        );

        const deny = (status, message) => {
            if (asJson) res.status(status).json({ error: message });
            else res.status(status).send(message);
            return false;
        };

        if (!owner || owner.is_banned === 1) {
            return deny(403, "Accès refusé : compte suspendu ou introuvable.");
        }

        const providedKey = req.query?.key;
        const isOwnerSession = Boolean(req.session && req.session.userId === config.user_id);

        if (providedKey !== undefined && !isOwnerSession) {
            if (!owner.widget_key || providedKey !== owner.widget_key) {
                return deny(403, "Accès refusé : clé de diffusion invalide.");
            }
        } else if (process.env.REQUIRE_PLAYER_WIDGET_KEY === 'true' && !isOwnerSession) {
            return deny(403, "Accès refusé : clé de diffusion requise.");
        }

        return true;
    }

    async getPlayers(req, res) {
        try { res.json(await this.playerRepo.getPlayerConfigsByUser(req.session.userId)); }
        catch (err) { res.status(500).json({ error: err.message }); }
    }

    async createPlayer(req, res) {
        try {
            const rawTwitch = typeof req.body?.twitchChannel === 'string' ? req.body.twitchChannel.trim() : '';
            const rawYoutube = typeof req.body?.youtubePlaylistId === 'string' ? req.body.youtubePlaylistId.trim() : '';

            let normalizedTwitch = null;
            if (rawTwitch) {
                normalizedTwitch = TwitchPlatform.normalizeChannelInput(rawTwitch);
                if (!normalizedTwitch) {
                    return res.status(400).json({ error: "Identifiant ou URL de chaîne Twitch invalide." });
                }
            }

            let normalizedYoutube = null;
            if (rawYoutube) {
                const checkYt = YouTubePlatform.normalizePlaylistInput(rawYoutube);
                if (!checkYt) {
                    return res.status(400).json({ error: "Playlist, chaîne Shorts ou URL YouTube invalide." });
                }
                // Conserve la saisie nettoyée (ou l'ID extrait) afin que YouTubePlatform.getMedia résolve PL..., UUSH... ou @handle
                normalizedYoutube = rawYoutube;
            }

            const result = await this.playerRepo.createPlayerConfig(
                req.session.userId,
                req.body?.name,
                normalizedTwitch,
                normalizedYoutube
            );
            res.json({ success: true, ...result });
        } catch (err) {
            const isClientError = err.message.includes('UNIQUE') || err.message.includes('requis');
            res.status(isClientError ? 400 : 500).json({ error: err.message });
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
            if (!(await this.authorizeWidgetRequest(req, res, config, true))) return;

            res.json(await this._fetchMedia(config));
        } catch (err) { res.status(500).json({ error: err.message }); }
    }

    async trackMedia(req, res) {
        try {
            const config = await this.playerRepo.getPlayerConfigByUuid(req.params.uuid);
            if (!config) {
                return res.status(404).json({ error: "Invalide" });
            }
            if (!(await this.authorizeWidgetRequest(req, res, config, true))) return;

            const platform = typeof req.body?.platform === 'string'
                ? req.body.platform.trim().toLowerCase()
                : '';
            if (!ALLOWED_MEDIA_PLATFORMS.has(platform)) {
                return res.status(400).json({ error: "Plateforme média invalide." });
            }

            // Anti-spam léger par UUID (ignore les rafales anormales < 1,5s sans bloquer le widget)
            const now = Date.now();
            const rateKey = `${req.params.uuid}`;
            const lastTs = this.lastTrackTimestamps.get(rateKey) || 0;
            if (now - lastTs >= TRACK_COOLDOWN_MS) {
                if (this.lastTrackTimestamps.size > 500) {
                    for (const [k, ts] of this.lastTrackTimestamps.entries()) {
                        if (now - ts > 5 * 60 * 1000) this.lastTrackTimestamps.delete(k);
                    }
                }
                this.lastTrackTimestamps.set(rateKey, now);
                this.dispatcher.dispatchMediaPlayed(config.user_id, platform);
            }

            res.json({ success: true });
        } catch (err) { res.status(500).json({ error: err.message }); }
    }

    async _fetchMedia(config) {
        const userId = config.user_id;
        // Mode passif (connectLive: false) : charge uniquement les identifiants OAuth sans ouvrir IRC/EventSub à vide
        await this.context.platforms.initializeUserSession(userId, { connectLive: false });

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
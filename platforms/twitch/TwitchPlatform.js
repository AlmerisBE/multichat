const BasePlatform = require('../../core/platforms/BasePlatform');
const TwitchOAuthManager = require('./oauth/TwitchOAuthManager');
const TwitchEventManager = require('./events/TwitchEventManager');
const TwitchAnalyticsManager = require('./analytics/TwitchAnalyticsManager');
const Logger = require('../../core/utils/Logger');
const TwitchApiClient = require('./api/TwitchApiClient');
const axios = require('axios');

class TwitchPlatform extends BasePlatform {
    constructor(config, context, userId = null) {
        super('twitch', config, context, userId);

        this.oauthManager = new TwitchOAuthManager(config, this.context, this.userId);
        this.apiClient = new TwitchApiClient(this.userId, this.oauthManager);
        this.eventManager = new TwitchEventManager(config, this.oauthManager, this.apiClient, (type, payload) => this._handleSubManagerEvents(type, payload));
        this.analyticsManager = new TwitchAnalyticsManager(this.userId, this.apiClient);
        this._recentEvents = new Map();
        this.mediaCache = new Map();
        this.MEDIA_CACHE_TTL_MS = 10 * 60 * 1000;

        this.router = this.oauthManager.router;

        // ⚡ RELAIS VITAL : On fait remonter les événements OAuth vers le PlatformManager
        this.oauthManager.on('oauth_success', (id) => this.emit('oauth_success', id));
        this.oauthManager.on('oauth_force_disconnect', (id) => this.emit('oauth_force_disconnect', id));
    }

    async init() {
        return await this.oauthManager.init();
    }

    async loadUserCredentials(userId) {
        return await this.oauthManager.loadUserCredentials(userId);
    }

    /**
     * Lancement de la machine IRC + EventSub
     */
    connect() {
        // Indispensable pour la stabilité multi-utilisateurs !
        this.eventManager.start(this.userId);
    }

    /**
     * 🧼 DESTRUCTEUR NETTOYAGE : Invoqué uniquement lors d'un arrêt total ou reset forcé
     */
    disconnect() {
        Logger.info("[TWITCH] Arrêt forcé des liaisons IRC et EventSub.");
        this.eventManager.stop();
        this._recentEvents.clear();
        this.mediaCache.clear();
    }

    // ✂️ Ligne supprimée : _stopLiveServices() {} (Twitch ne s'endort jamais en OnAirSleep)

    /**
     * 🔌 INTERCEPTION INTERNE : Réveil du module en sortie de veille
     */
    _startLiveServices() {
        Logger.info("[TWITCH] Rallumage des services IRC et EventSub.");
        this.eventManager.start(this.userId);
        return true;
    }

    /**
     * 🔌 INTERCEPTION INTERNE : Invoqué par la classe mère lors d'un onAirSleep()
     * Déconnecte proprement le WebSocket EventSub pour éviter les doublons au réveil
     * @protected
     */
    _stopLiveServices() {
        Logger.info("[TWITCH] Nettoyage des services EventSub et IRC en période de veille.");
        this.eventManager.stop();
    }

    /**
     * Envoi d'un message vers le chat externe
     */
    async sendMessage(text) {
        return await this.eventManager.sendChatMessage(text);
    }

    /**
     * 🛰️ AIGUILLAGE CENTRAL : Réceptionne les actions des sous-managers et les traduit en événements de BasePlatform
     * @private
     */
    _handleSubManagerEvents(type, payload) {
        switch (type) {
            case 'message':
                this.emitMessage(payload.author, payload.text, payload.color, {
                    isHighlight: payload.isHighlight,
                    meta: payload.meta,
                    id: payload.id
                });
                break;
            case 'members':
                this.emitMemberList(payload);
                break;
            case 'event': {
                if (payload.type === 'cheer' || payload.type === 'redeem') {
                    const now = Date.now();
                    for (const [k, ts] of this._recentEvents.entries()) {
                        if (now - ts > 3000) this._recentEvents.delete(k);
                    }
                    const dedupKey = `${payload.type}:${(payload.username || '').toLowerCase()}`;
                    if (this._recentEvents.has(dedupKey)) break;
                    this._recentEvents.set(dedupKey, now);
                }
                this.emitEvent(payload.type, payload.username, payload.detail_text);
                if (payload.chatHighlight) {
                    this.emitMessage(
                        payload.username,
                        payload.chatHighlight.text || '',
                        payload.chatHighlight.color || '#ffd700',
                        { isHighlight: true, meta: payload.chatHighlight.meta }
                    );
                }
                break;
            }
            case 'rollback':
                this.emitRollback();
                break;
        }
    }

    /**
     * Surcharge de la méthode parente de callback pour y injecter l'userId
     */
    async handleCallback(code, userId) {
        return await this.oauthManager.handleCallback(code, userId);
    }

    async getMetrics() {
        return await this.analyticsManager.getMetrics();
    }

    /**
     * Extraction des clips Twitch MP4 (Décodage VAP/Legacy)
     */
    async getMedia(playerConfig) {
        const channelName = playerConfig.twitch_channel;
        if (!channelName) return [];

        const cacheKey = channelName.trim().toLowerCase();
        const now = Date.now();
        if (this.mediaCache.has(cacheKey)) {
            const cached = this.mediaCache.get(cacheKey);
            if ((now - cached.timestamp) < this.MEDIA_CACHE_TTL_MS) {
                return cached.data;
            }
        }

        let twitchClips = [];
        try {
            const userRes = await this.apiClient.get('/users', { login: cacheKey });
            const broadcasterId = userRes.data.data[0]?.id;

            if (broadcasterId) {
                const clipsRes = await this.apiClient.get('/clips', { broadcaster_id: broadcasterId, first: 30 });

                if (clipsRes.data.data) {
                    let gqlRes = null;
                    try {
                        const gqlPayload = clipsRes.data.data.map(c => ({
                            operationName: "VideoAccessToken_Clip",
                            variables: { slug: c.id },
                            query: "query VideoAccessToken_Clip($slug: ID!) { clip(slug: $slug) { playbackAccessToken(params: { platform: \"web\", playerBackend: \"mediaplayer\", playerType: \"site\" }) { signature value } } }"
                        }));

                        const dynamicDeviceId = require('crypto').randomBytes(16).toString('hex');

                        gqlRes = await axios.post('https://gql.twitch.tv/gql', gqlPayload, {
                            headers: {
                                'Client-ID': 'kimne78kx3ncx6brgo4mv6wki5h1ko',
                                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                                'Origin': 'https://www.twitch.tv',
                                'Referer': 'https://www.twitch.tv/',
                                'Device-ID': dynamicDeviceId
                            }
                        });

                        if (gqlRes.data && Array.isArray(gqlRes.data) && gqlRes.data[0]?.errors) {
                            Logger.warn("[TWITCH-MEDIA] Twitch GQL a renvoyé des erreurs internes :", JSON.stringify(gqlRes.data[0].errors));
                        }

                    } catch (e) { Logger.warn("[TWITCH-MEDIA] Avertissement GQL :", e.message); }

                    twitchClips = clipsRes.data.data.map((c, i) => {
                        let mp4Url = "";
                        let fallbackUrl = "";
                        const tk = gqlRes && gqlRes.data[i]?.data?.clip?.playbackAccessToken;

                        if (tk && tk.signature && tk.value) {
                            try {
                                const tokenData = JSON.parse(tk.value);
                                if (tokenData.clip_uri) {
                                    // 🟢 Décodage URL VAP avec les jetons
                                    const baseUrl = tokenData.clip_uri;
                                    mp4Url = `${baseUrl}?sig=${tk.signature}&token=${encodeURIComponent(tk.value)}`;
                                    fallbackUrl = mp4Url.replace('1080/index.mp4', '720/index.mp4');
                                } else {
                                    const baseUrl = c.thumbnail_url.split('-preview-')[0] + '.mp4';
                                    mp4Url = `${baseUrl}?sig=${tk.signature}&token=${encodeURIComponent(tk.value)}`;
                                    fallbackUrl = mp4Url;
                                }
                            } catch (err) { Logger.error("[TWITCH-DEBUG] Erreur parsing token :", err.message); }
                        } else {
                            const baseUrl = c.thumbnail_url.split('-preview-')[0] + '.mp4';
                            mp4Url = baseUrl;
                            fallbackUrl = baseUrl;
                        }

                        return { type: 'twitch', id: mp4Url, fallback_id: fallbackUrl, duration: c.duration };
                    });

                    if (twitchClips.length > 0) {
                        this.mediaCache.set(cacheKey, { timestamp: now, data: twitchClips });
                    }
                }
            }
        } catch (e) {
            Logger.error("[TWITCH-MEDIA] Erreur d'extraction média :", e.message);
        }

        return twitchClips;
    }

    getManifest() {
        return {
            id: this.name,
            displayName: 'Twitch',
            icon: 'bi-twitch',
            color: '#6441A5',
            stylesheetUrl: `/assets/twitch/css/twitch.css`
        };
    }
}

module.exports = TwitchPlatform;
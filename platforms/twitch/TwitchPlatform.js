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

    async loadMediaCredentials(userId) {
        return await this.oauthManager.loadAnyCredentials(userId);
    }

    /**
     * Lancement de la machine IRC + EventSub (uniquement si les directs ne sont pas en pause)
     */
    connect() {
        if (this._liveEnabled === false) {
            Logger.info("[TWITCH] Directs en pause — IRC et EventSub maintenus éteints (Régie Clips conservée).");
            return;
        }
        this.eventManager.start(this.userId);
    }

    /**
     * Mise en pause à chaud des directs sans vider le cache des Clips de la Régie OBS
     */
    disconnectLive() {
        this.isOnAir = false;
        this.eventManager.stop();
        this._recentEvents.clear();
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

    /**
     * 🔌 INTERCEPTION INTERNE : Réveil du module en sortie de veille
     */
    _startLiveServices() {
        if (this._liveEnabled === false) return false;
        Logger.info("[TWITCH] Rallumage des services IRC et EventSub.");
        this.eventManager.start(this.userId);
        return true;
    }

    /**
     * 🔌 INTERCEPTION INTERNE : Invoqué par la classe mère lors d'un onAirSleep()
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
        if (this._liveEnabled === false) return false;
        return await this.eventManager.sendChatMessage(text);
    }

    /**
     * 🛰️ AIGUILLAGE CENTRAL : Réceptionne les actions des sous-managers et les traduit en événements de BasePlatform
     * @private
     */
    _handleSubManagerEvents(type, payload) {
        if (this._liveEnabled === false) return;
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
                this.emitEvent(payload.type, payload.username, payload.detail_text, {
                    isGiftRecipient: payload.isGiftRecipient
                });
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
        if (this._liveEnabled === false) return null;
        return await this.analyticsManager.getMetrics();
    }

    static normalizeChannelInput(rawInput) {
        if (!rawInput || typeof rawInput !== 'string') return '';
        let cleaned = rawInput.trim();
        if (!cleaned) return '';

        try {
            if (/^https?:\/\//i.test(cleaned) || cleaned.toLowerCase().includes('twitch.tv/')) {
                const withProto = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
                const parsed = new URL(withProto);
                const segments = parsed.pathname.split('/').filter(Boolean);
                if (segments.length > 0) {
                    cleaned = segments[0];
                }
            }
        } catch (_) {}

        cleaned = cleaned.replace(/^@+/, '').split(/[/?#]/)[0].trim().toLowerCase();
        return /^[a-z0-9_]{2,25}$/.test(cleaned) ? cleaned : '';
    }

    /**
     * Extraction des clips Twitch MP4 (reste active pour la Régie OBS même si les directs sont en pause)
     */
    async getMedia(playerConfig) {
        const cacheKey = TwitchPlatform.normalizeChannelInput(playerConfig?.twitch_channel);
        if (!cacheKey) return [];

        const now = Date.now();
        if (this.mediaCache.has(cacheKey)) {
            const cached = this.mediaCache.get(cacheKey);
            const validByTtl = (now - cached.timestamp) < this.MEDIA_CACHE_TTL_MS;
            const validByToken = !cached.expiresAt || (cached.expiresAt - now) > 90 * 1000;
            if (validByTtl && validByToken) {
                return cached.data;
            }
            this.mediaCache.delete(cacheKey);
        }

        let twitchClips = [];
        try {
            const userRes = await this.apiClient.get('/users', { login: cacheKey });
            const broadcasterId = userRes.data?.data?.[0]?.id;

            if (broadcasterId) {
                const clipsRes = await this.apiClient.get('/clips', { broadcaster_id: broadcasterId, first: 30 });

                if (Array.isArray(clipsRes.data?.data) && clipsRes.data.data.length > 0) {
                    let gqlRes = null;
                    try {
                        const gqlPayload = clipsRes.data.data.map(c => ({
                            operationName: "VideoAccessToken_Clip",
                            variables: { slug: c.id },
                            query: "query VideoAccessToken_Clip($slug: ID!) { clip(slug: $slug) { videoQualities { frameRate quality sourceURL } playbackAccessToken(params: { platform: \"web\", playerBackend: \"mediaplayer\", playerType: \"site\" }) { signature value } } }"
                        }));

                        const dynamicDeviceId = require('crypto').randomBytes(16).toString('hex');

                        gqlRes = await axios.post('https://gql.twitch.tv/gql', gqlPayload, {
                            headers: {
                                'Client-ID': 'kimne78kx3ncx6brgo4mv6wki5h1ko',
                                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                                'Origin': 'https://www.twitch.tv',
                                'Referer': 'https://www.twitch.tv/',
                                'Device-ID': dynamicDeviceId
                            },
                            timeout: 8000
                        });

                        if (gqlRes.data && Array.isArray(gqlRes.data) && gqlRes.data[0]?.errors) {
                            Logger.warn("[TWITCH-MEDIA] Twitch GQL a renvoyé des erreurs internes :", JSON.stringify(gqlRes.data[0].errors));
                        }

                    } catch (e) { Logger.warn("[TWITCH-MEDIA] Avertissement GQL :", e.message); }

                    let earliestExpiry = Infinity;

                    twitchClips = clipsRes.data.data.map((c, i) => {
                        let mp4Url = "";
                        let fallbackUrl = "";
                        let expiresAt = now + (20 * 60 * 1000);

                        const clipNode = gqlRes && gqlRes.data?.[i]?.data?.clip;
                        const tk = clipNode?.playbackAccessToken;
                        const qualities = Array.isArray(clipNode?.videoQualities)
                            ? [...clipNode.videoQualities]
                                .filter((q) => q && q.sourceURL)
                                .sort((a, b) => (parseInt(b.quality, 10) || 0) - (parseInt(a.quality, 10) || 0))
                            : [];

                        if (tk && tk.signature && tk.value) {
                            const queryAuth = `?sig=${encodeURIComponent(tk.signature)}&token=${encodeURIComponent(tk.value)}`;
                            try {
                                const tokenData = JSON.parse(tk.value);
                                if (tokenData.expires && Number.isFinite(Number(tokenData.expires))) {
                                    expiresAt = Number(tokenData.expires) * 1000;
                                }

                                if (qualities.length > 0) {
                                    mp4Url = `${qualities[0].sourceURL}${queryAuth}`;
                                    const lowerQuality = qualities.find((q) => (parseInt(q.quality, 10) || 0) <= 720 && q.sourceURL !== qualities[0].sourceURL)
                                        || qualities[1];
                                    fallbackUrl = lowerQuality ? `${lowerQuality.sourceURL}${queryAuth}` : "";
                                } else if (tokenData.clip_uri) {
                                    const baseUrl = tokenData.clip_uri;
                                    mp4Url = `${baseUrl}${queryAuth}`;
                                    fallbackUrl = baseUrl.includes('1080/index.mp4')
                                        ? mp4Url.replace('1080/index.mp4', '720/index.mp4')
                                        : "";
                                } else if (typeof c.thumbnail_url === 'string' && c.thumbnail_url.includes('-preview-')) {
                                    const baseUrl = c.thumbnail_url.split('-preview-')[0] + '.mp4';
                                    mp4Url = `${baseUrl}${queryAuth}`;
                                }
                            } catch (err) {
                                Logger.error("[TWITCH-DEBUG] Erreur parsing token :", err.message);
                            }
                        } else if (typeof c.thumbnail_url === 'string' && c.thumbnail_url.includes('-preview-')) {
                            mp4Url = c.thumbnail_url.split('-preview-')[0] + '.mp4';
                        }

                        if (!mp4Url) return null;
                        if (expiresAt < earliestExpiry) earliestExpiry = expiresAt;

                        return {
                            type: 'twitch',
                            id: mp4Url,
                            fallback_id: fallbackUrl,
                            duration: c.duration || 30,
                            expiresAt
                        };
                    }).filter(Boolean);

                    if (twitchClips.length > 0) {
                        this.mediaCache.set(cacheKey, {
                            timestamp: now,
                            expiresAt: Number.isFinite(earliestExpiry) ? earliestExpiry : (now + this.MEDIA_CACHE_TTL_MS),
                            data: twitchClips
                        });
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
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

        this.oauthManager = new TwitchOAuthManager(config, this.context);
        this.apiClient = new TwitchApiClient(this.userId, this.oauthManager);
        this.eventManager = new TwitchEventManager(config, this.oauthManager, this.apiClient, (type, payload) => this._handleSubManagerEvents(type, payload));
        this.analyticsManager = new TwitchAnalyticsManager(this.userId, this.apiClient);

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
     * Extinction globale du module Twitch
     */
    disconnect() {
        this.eventManager.stop();
    }

    /**
     * 🛰️ AIGUILLAGE CENTRAL : Réceptionne les actions des sous-managers et les traduit en événements de BasePlatform
     * @private
     */
    _handleSubManagerEvents(type, payload) {
        switch (type) {
            case 'message':
                this.emitMessage(payload.author, payload.text, payload.color);
                break;
            case 'members':
                this.emitMemberList(payload);
                break;
            case 'event':
                this.emitEvent(payload.type, payload.username, payload.detail_text);
                break;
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

        let twitchClips = [];
        try {
            const userRes = await this.apiClient.get('/users', { login: channelName.trim() });
            const broadcasterId = userRes.data.data[0]?.id;
            Logger.info("broadcasterId: " + broadcasterId);

            if (broadcasterId) {
                const clipsRes = await this.apiClient.get('/clips', { broadcaster_id: broadcasterId, first: 30 });
                if (clipsRes.data.data) {
                    let gqlRes = null;
                    try {
                        // ⚡ L'ASTUCE : Requête brute (sans Hash) pour forcer l'API à nous répondre
                        const gqlPayload = clipsRes.data.data.map(c => ({
                            query: "query VideoAccessToken_Clip($slug: ID!) { clip(slug: $slug) { playbackAccessToken(signatureAlgorithm: PERCENT_100) { signature value } videoQualities { quality sourceURL } } }",
                            variables: { slug: c.id }
                        }));

                        // On génère un Device-ID aléatoire pour esquiver l'anti-bot
                        const deviceId = require('crypto').randomBytes(16).toString('hex');

                        gqlRes = await axios.post('https://gql.twitch.tv/gql', gqlPayload, {
                            headers: {
                                'Client-ID': 'kimne78kx3ncx6brgo4mv6wki5h1ko',
                                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                                'Origin': 'https://www.twitch.tv',
                                'Referer': 'https://www.twitch.tv/',
                                'Device-ID': deviceId
                            }
                        });
                    } catch (e) { Logger.warn("[TWITCH] Avertissement GQL :", e.message); }

                    twitchClips = clipsRes.data.data.map((c, i) => {
                        let mp4Url = "";
                        let fallbackUrl = "";

                        const clipNode = gqlRes && gqlRes.data[i]?.data?.clip;
                        const tk = clipNode?.playbackAccessToken;
                        const vq = clipNode?.videoQualities;

                        Logger.info("Token récupéré (tk) : " + (tk ? "OUI" : "NON"));

                        if (tk && tk.signature && tk.value) {
                            // 🟢 1. UTILISATION DES URLs NATIVES FOURNIES PAR TWITCH
                            if (vq && vq.length > 0) {
                                mp4Url = `${vq[0].sourceURL}?sig=${tk.signature}&token=${encodeURIComponent(tk.value)}`;
                                const fallbackNode = vq.find(q => q.quality === '720' || q.quality === '720p') || vq[vq.length - 1];
                                fallbackUrl = `${fallbackNode.sourceURL}?sig=${tk.signature}&token=${encodeURIComponent(tk.value)}`;
                            }
                            // 🟠 2. FALLBACK DE DÉCODAGE
                            else {
                                try {
                                    const tokenData = JSON.parse(tk.value);
                                    if (tokenData.clip_uri) {
                                        const baseUrl = tokenData.clip_uri;
                                        mp4Url = `${baseUrl}?sig=${tk.signature}&token=${encodeURIComponent(tk.value)}`;
                                        fallbackUrl = mp4Url.replace('1080/index.mp4', '720/index.mp4');
                                    } else {
                                        const baseUrl = c.thumbnail_url.split('-preview')[0] + '.mp4';
                                        mp4Url = `${baseUrl}?sig=${tk.signature}&token=${encodeURIComponent(tk.value)}`;
                                        fallbackUrl = mp4Url;
                                    }
                                } catch (err) { Logger.error("[TWITCH] Erreur parsing token :", err.message); }
                            }
                        } else {
                            // 🔴 3. SECOURS ABSOLU AVEC RECONSTRUCTION VAP (Si GraphQL plante)
                            if (c.thumbnail_url.includes('twitch-vap-video-assets')) {
                                const basePath = c.thumbnail_url.split('/thumb/')[0];
                                const videoDomain = basePath.replace('static-cdn.jtvnw.net/twitch-video-assets', 'production.assets.clips.twitchcdn.net/v2');
                                mp4Url = `${videoDomain}/1080/index.mp4`;
                                fallbackUrl = `${videoDomain}/720/index.mp4`;
                            } else {
                                const baseUrl = c.thumbnail_url.split('-preview')[0] + '.mp4';
                                mp4Url = baseUrl;
                                fallbackUrl = baseUrl;
                            }
                        }

                        Logger.info("mp4Url finale: " + mp4Url);
                        Logger.info("duration: " + c.duration);

                        return { type: 'twitch', id: mp4Url, fallback_id: fallbackUrl, duration: c.duration };
                    });
                }
            }
        } catch (e) {
            Logger.error("[TWITCH] Erreur d'extraction média :", e.message);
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
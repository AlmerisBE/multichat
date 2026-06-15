const BasePlatform = require('../../core/platforms/BasePlatform');
const YouTubeOAuthManager = require('./oauth/YouTubeOAuthManager');
const YouTubeEventManager = require('./events/YouTubeEventManager');
const YouTubeAnalyticsManager = require('./analytics/YouTubeAnalyticsManager');
const Logger = require('../../core/utils/Logger');
const YouTubeApiClient = require('./api/YouTubeApiClient');

class YouTubePlatform extends BasePlatform {
    constructor(config, context, userId = null) {
        super('youtube', config, context, userId);

        this.oauthManager = new YouTubeOAuthManager(config, this.context);
        this.apiClient = new YouTubeApiClient(this.userId, this.oauthManager);
        this.eventManager = new YouTubeEventManager(config, this.oauthManager, this.apiClient, (type, payload) => this._handleSubManagerEvents(type, payload));
        this.analyticsManager = new YouTubeAnalyticsManager(this.userId, this.apiClient);
        
        this.router = this.oauthManager.router;

        // ⚡ RELAIS VITAL : On fait remonter les événements OAuth vers le PlatformManager
        this.oauthManager.on('oauth_success', (id) => this.emit('oauth_success', id));
        this.oauthManager.on('oauth_force_disconnect', (id) => this.emit('oauth_force_disconnect', id));

        // Cache mémoire pour éviter le spam OBS Studio
        this.mediaCache = new Map();
    }

    async init() {
        return await this.oauthManager.init();
    }

    /**
     * 👤 Pont multi-utilisateur : Relaye l'ID de session vers le manager d'authentification Google
     */
    async loadUserCredentials(userId) {
        return await this.oauthManager.loadUserCredentials(userId);
    }

    /**
     * Pont de transmission de l'identifiant utilisateur vers la couche OAuth parente
     */
    async loadUserCredentials(userId) {
        return await this.oauthManager.loadUserCredentials(userId);
    }

    connect() {
        Logger.info(`[YOUTUBE] Module initialisé et parqué en attente d'un signal de mise en direct (On Air).`);
    }

    /**
     * Intercepte le réveil On Air déclenché par le serveur
     */
    _startLiveServices() {
        return this.eventManager.start();
    }

    /**
     * Intercepte l'extinction Off Air déclenchée par le serveur
     */
    _stopLiveServices() {
        this.eventManager.stop();
    }

/**
     * Extinction forcée et nettoyage manuel (Ex: Arrêt du serveur / purge de jetons)
     */
    disconnect() {
        this._stopLiveServices();
        this.eventManager.disconnect(); // 🔌 Nettoie explicitement les pointeurs d'intervalles passifs
        Logger.info("[YOUTUBE] Module explicitement déconnecté et timers purgés.");
    }

    async sendMessage(text) {
        return await this.eventManager.sendChatMessage(text);
    }

    /**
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

    async getMetrics() {
        return await this.analyticsManager.getMetrics();
    }

    /**
     * ⚡ DÉLÉGATION : Extraction des vidéos YouTube depuis la configuration
     */
    async getMedia(playerConfig) {
        const playlistId = playerConfig.youtube_playlist_id;
        if (!playlistId) return [];

        // ⚡ OPTIMISATION QUOTA : Cache de 15 minutes pour éviter de requêter YouTube à chaque changement de scène OBS
        const now = Date.now();
        if (this.mediaCache.has(playlistId)) {
            const cached = this.mediaCache.get(playlistId);
            if (now - cached.timestamp < 15 * 60 * 1000) {
                return cached.data;
            }
        }

        try {
            const youtube = await this.apiClient.getClient();
            const ytRes = await youtube.playlistItems.list({
                part: 'contentDetails', playlistId: playlistId, maxResults: 50
            });
            if (ytRes.data.items) {
                const result = ytRes.data.items.map(i => ({ type: 'youtube', id: i.contentDetails.videoId }));
                
                // Sauvegarde dans le cache
                this.mediaCache.set(playlistId, { timestamp: now, data: result });
                return result;
            }
        } catch (e) {
            Logger.error("[YOUTUBE] Erreur d'extraction média :", e.message);
        }
        return [];
    }

    getManifest() {
        return {
            id: this.name,
            displayName: 'YouTube Live',
            icon: 'bi-youtube',
            color: '#FF0000',
            stylesheetUrl: `/assets/youtube/css/youtube.css`
        };
    }
}

module.exports = YouTubePlatform;
const { google } = require('googleapis');
const Logger = require('../../../core/utils/Logger');

class YouTubeApiClient {
    constructor(userId, oauthManager) {
        this.userId = userId;
        this.oauthManager = oauthManager;
        this.youtube = null;

        // ⚡ CACHE INTERNE : Évite la double scrutation et protège le quota de 10 000 points
        this.cachedVideoId = null;
        this.cachedLiveChatId = null;
        this.cacheTimestamp = 0;
        this.CACHE_DURATION = 5 * 60 * 1000; // Valable 5 minutes
    }

    /**
     * Fournit une instance google.youtube toujours authentifiée
     */
    async getClient() {
        if (!this.oauthManager.oauth2Client || !this.oauthManager.tokens) {
            await this.oauthManager.loadUserCredentials(this.userId);
        }
        if (!this.oauthManager.oauth2Client || !this.oauthManager.tokens) {
            throw new Error("Client YouTube non authentifié");
        }
        if (!this.youtube) {
            this.youtube = google.youtube({ version: 'v3', auth: this.oauthManager.oauth2Client });
        }
        return this.youtube;
    }

    /**
     * ⚡ AGNOSTIQUE & OPTIMISÉ : Récupère l'ID du Live Chat actif (avec mise en cache)
     * Coût de la première détection : 2 points. Appels suivants : 0 point.
     */
    async getActiveLiveChatId() {
        const now = Date.now();
        // Si le cache est encore valide, on le sert immédiatement
        if (this.cachedLiveChatId && (now - this.cacheTimestamp) < this.CACHE_DURATION) {
            return this.cachedLiveChatId;
        }

        try {
            const youtube = await this.getClient();
            Logger.info("[YOUTUBE-API] Cache expiré ou vide. Résolution de la diffusion active...");

            // 1. Recherche du broadcast actif (Coût : 1 point)
            const broadcastRes = await youtube.liveBroadcasts.list({
                part: 'id',
                broadcastStatus: 'active',
                broadcastType: 'all'
            });

            if (!broadcastRes.data.items || broadcastRes.data.items.length === 0) {
                this._clearCache();
                return null;
            }

            this.cachedVideoId = broadcastRes.data.items[0].id;

            // 2. Extraction du Live Chat ID (Coût : 1 point)
            const videoRes = await youtube.videos.list({
                part: 'liveStreamingDetails',
                id: this.cachedVideoId
            });

            this.cachedLiveChatId = videoRes.data.items[0]?.liveStreamingDetails?.activeLiveChatId || null;
            this.cacheTimestamp = Date.now();

            return this.cachedLiveChatId;
        } catch (e) {
            Logger.error("[YOUTUBE-API] Erreur lors de la résolution du LiveChat ID :", e.message);
            this._clearCache();
            return null;
        }
    }

    /**
     * ⚡ AGNOSTIQUE & OPTIMISÉ : Récupère l'ID de la vidéo du live sans refaire de requête
     */
    async getActiveVideoId() {
        if (!this.cachedVideoId) {
            await this.getActiveLiveChatId(); // Force la résolution globale
        }
        return this.cachedVideoId;
    }

    /**
     * Force la purge du cache (Invoqué lors du passage hors ligne)
     */
    _clearCache() {
        this.cachedVideoId = null;
        this.cachedLiveChatId = null;
        this.cacheTimestamp = 0;
    }
}
module.exports = YouTubeApiClient;
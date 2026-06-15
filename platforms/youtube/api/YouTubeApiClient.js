const { google } = require('googleapis');
const Logger = require('../../../core/utils/Logger');

class YouTubeApiClient {
    constructor(userId, oauthManager) {
        this.userId = userId;
        this.oauthManager = oauthManager;
        this.youtube = null;

        this.cachedVideoId = null;
        this.cachedLiveChatId = null;
        this.cacheTimestamp = 0;
        this.CACHE_DURATION = 5 * 60 * 1000; // Valable 5 minutes
    }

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

    async getActiveLiveChatId() {
        const now = Date.now();
        
        // On vérifie UNIQUEMENT le timestamp. 
        // Ainsi, même si le résultat précédent était "null" (hors ligne), on respecte le délai de 5 minutes de silence radio !
        if ((now - this.cacheTimestamp) < this.CACHE_DURATION) {
            return this.cachedLiveChatId;
        }

        try {
            const youtube = await this.getClient();
            Logger.info("[YOUTUBE-API] Cache expiré. Résolution de la diffusion active...");

            const broadcastRes = await youtube.liveBroadcasts.list({
                part: 'id',
                broadcastStatus: 'active',
                broadcastType: 'all'
            });

            if (!broadcastRes.data.items || broadcastRes.data.items.length === 0) {
                // On enregistre l'heure de la vérification pour mettre en cache l'état "HORS LIGNE"
                this.cachedVideoId = null;
                this.cachedLiveChatId = null;
                this.cacheTimestamp = Date.now(); 
                return null;
            }

            this.cachedVideoId = broadcastRes.data.items[0].id;

            const videoRes = await youtube.videos.list({
                part: 'liveStreamingDetails',
                id: this.cachedVideoId
            });

            this.cachedLiveChatId = videoRes.data.items[0]?.liveStreamingDetails?.activeLiveChatId || null;
            this.cacheTimestamp = Date.now();

            return this.cachedLiveChatId;
        } catch (e) {
            Logger.error("[YOUTUBE-API] Erreur lors de la résolution du LiveChat ID :", e.message);
            // ⚡ RÉSILIENCE : En cas d'erreur (ex: quota dépassé), on bloque aussi les requêtes pendant 5 minutes
            this.cacheTimestamp = Date.now(); 
            return null;
        }
    }

    async getActiveVideoId() {
        if (!this.cachedVideoId) {
            await this.getActiveLiveChatId();
        }
        return this.cachedVideoId;
    }

    _clearCache() {
        this.cachedVideoId = null;
        this.cachedLiveChatId = null;
        this.cacheTimestamp = 0;
    }
}
module.exports = YouTubeApiClient;
const Logger = require('../../../core/utils/Logger');

class YouTubeAnalyticsManager {
    constructor(userId, apiClient) {
        this.userId = userId;
        this.api = apiClient;
    }

    async getMetrics() {
        if (!this.userId) return null;
        try {
            // ⚡ Extraction de l'ID vidéo mis en cache par le client API (Coût : 0 point !)
            const videoId = await this.api.getActiveVideoId();
            if (!videoId) return null;

            const youtube = await this.api.getClient();
            // On fait uniquement la requête de métriques (Coût : 1 point)
            const videoRes = await youtube.videos.list({ part: 'liveStreamingDetails', id: videoId });
            
            if (videoRes.data.items && videoRes.data.items.length > 0) {
                return {
                    viewers: parseInt(videoRes.data.items[0].liveStreamingDetails?.concurrentViewers || 0, 10),
                    gameName: null
                };
            }
        } catch (e) {
            Logger.warn("[YOUTUBE-ANALYTICS] Échec API :", e.message);
        }
        return null;
    }
}
module.exports = YouTubeAnalyticsManager;
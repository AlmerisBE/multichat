const Logger = require('../../../core/utils/Logger');

class YouTubeAnalyticsManager {
    constructor(userId, apiClient) {
        this.userId = userId;
        this.api = apiClient;
    }

    async getMetrics() {
        if (!this.userId) return null;
        try {
            // ⚡ Zéro appel de découverte si aucun direct YouTube n'est actif en cache (0 point sur un stream 100% Twitch !)
            const videoId = typeof this.api.peekActiveVideoId === 'function'
                ? this.api.peekActiveVideoId()
                : await this.api.getActiveVideoId();
            if (!videoId) return null;

            const youtube = await this.api.getClient();
            // Requête légère de métriques (Coût : 1 unité toutes les 5 min = 120 pts sur 10h)
            const videoRes = await youtube.videos.list({ part: 'liveStreamingDetails', id: videoId });
            await this.api.quotaGovernor?.recordCall?.('videos.list', 1);
            
            if (videoRes.data.items && videoRes.data.items.length > 0) {
                const details = videoRes.data.items[0].liveStreamingDetails;
                if (details?.actualEndTime) {
                    this.api._clearCache?.(true);
                    return null;
                }
                return {
                    viewers: parseInt(details?.concurrentViewers || 0, 10),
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
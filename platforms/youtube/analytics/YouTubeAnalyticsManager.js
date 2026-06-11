const Logger = require('../../../core/utils/Logger');

class YouTubeAnalyticsManager {
    constructor(userId, apiClient) {
        this.userId = userId;
        this.api = apiClient;
    }

    async getMetrics() {
        if (!this.userId) return null;
        try {
            const youtube = await this.api.getClient(); // ⚡ Récupération propre
            const broadcastRes = await youtube.liveBroadcasts.list({ part: 'id', broadcastStatus: 'active', broadcastType: 'all' });
            
            if (broadcastRes.data.items && broadcastRes.data.items.length > 0) {
                const videoId = broadcastRes.data.items[0].id;
                const videoRes = await youtube.videos.list({ part: 'liveStreamingDetails', id: videoId });
                
                if (videoRes.data.items && videoRes.data.items.length > 0) {
                    return {
                        viewers: parseInt(videoRes.data.items[0].liveStreamingDetails?.concurrentViewers || 0, 10),
                        gameName: "YouTube Live" 
                    };
                }
            }
        } catch (e) {
            Logger.warn("[YOUTUBE-ANALYTICS] Échec API :", e.message);
        }
        return null;
    }
}
module.exports = YouTubeAnalyticsManager;
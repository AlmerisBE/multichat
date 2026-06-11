const Logger = require('../../../core/utils/Logger');

class TwitchAnalyticsManager {
    constructor(userId, apiClient) {
        this.userId = userId;
        this.api = apiClient; // ⚡ Injection du client API
    }

    async getMetrics() {
        if (!this.userId) return null;
        try {
            const userRes = await this.api.get('/users');
            const twitchUserId = userRes.data.data[0]?.id;
            if (!twitchUserId) return null;

            const streamRes = await this.api.get('/streams', { user_id: twitchUserId });
            
            if (streamRes.data.data.length > 0) {
                const stream = streamRes.data.data[0];
                return { viewers: stream.viewer_count || 0, gameName: stream.game_name || "Just Chatting" };
            }
        } catch (e) {
            Logger.warn("[TWITCH-ANALYTICS] Échec API :", e.message);
        }
        return null;
    }
}
module.exports = TwitchAnalyticsManager;
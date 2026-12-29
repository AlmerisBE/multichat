const Logger = require('../../../core/utils/Logger');

class TwitchAnalyticsManager {
    constructor(userId, apiClient) {
        this.userId = userId;
        this.api = apiClient; // ⚡ Injection du client API
        this.cachedTwitchUserId = null;
    }

    async _resolveTwitchUserId() {
        if (this.cachedTwitchUserId) return this.cachedTwitchUserId;
        const tokenUserId = this.api.oauthManager?.tokens?.twitch_user_id;
        if (tokenUserId) {
            this.cachedTwitchUserId = tokenUserId;
            return tokenUserId;
        }
        const userRes = await this.api.get('/users');
        this.cachedTwitchUserId = userRes.data?.data?.[0]?.id || null;
        return this.cachedTwitchUserId;
    }

    async getMetrics() {
        if (!this.userId) return null;
        try {
            const twitchUserId = await this._resolveTwitchUserId();
            if (!twitchUserId) return null;

            const streamRes = await this.api.get('/streams', { user_id: twitchUserId });
            
            if (streamRes.data.data.length > 0) {
                const stream = streamRes.data.data[0];
                const actualGame = (stream.game_name && stream.game_name !== "Just Chatting") ? stream.game_name : null;
                return { viewers: stream.viewer_count || 0, gameName: actualGame };
            }
        } catch (e) {
            Logger.warn("[TWITCH-ANALYTICS] Échec API :", e.message);
        }
        return null;
    }
}
module.exports = TwitchAnalyticsManager;
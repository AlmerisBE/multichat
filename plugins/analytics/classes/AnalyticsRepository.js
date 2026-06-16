class AnalyticsRepository {
    constructor(dbManager) {
        this.db = dbManager;
    }

    async startStreamSession(userId) {
        const query = `INSERT INTO stream_sessions (user_id) VALUES (?)`;
        const result = await this.db.run(query, [userId]);
        return result.lastID;
    }

    async endStreamSession(sessionId) {
        const query = `UPDATE stream_sessions SET end_time = CURRENT_TIMESTAMP WHERE id = ?`;
        await this.db.run(query, [sessionId]);
        return true;
    }

    async logStreamMetric(sessionId, platform, gameName, trueViewers, activeChatters, messagesCount, mediaPlayedCount, ignoredChatters = 0, ignoredMessages = 0) {
        const query = `
            INSERT INTO stream_metrics_log 
            (session_id, platform, game_name, true_viewer_count, active_chatters_count, messages_count, media_played_count, ignored_chatters_count, ignored_messages_count) 
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `;
        await this.db.run(query, [sessionId, platform, gameName, trueViewers, activeChatters, messagesCount, mediaPlayedCount, ignoredChatters, ignoredMessages]);
        return true;
    }

    async getStreamSessions(userId, limit = 20) {
        const query = `
            SELECT s.*, 
            (SELECT GROUP_CONCAT(game, ' / ') FROM (SELECT DISTINCT game_name as game FROM stream_metrics_log WHERE session_id = s.id AND game_name IS NOT NULL)) as games
            FROM stream_sessions s 
            WHERE s.user_id = ? ORDER BY s.start_time DESC LIMIT ?
        `;
        return await this.db.all(query, [userId, limit]);
    }

    async getSessionMetrics(sessionId) {
        const query = `SELECT * FROM stream_metrics_log WHERE session_id = ? ORDER BY timestamp ASC`;
        return await this.db.all(query, [sessionId]);
    }

    async getSessionEvents(sessionId, userId) {
        const session = await this.db.get(`SELECT start_time, end_time FROM stream_sessions WHERE id = ?`, [sessionId]);
        if (!session) return [];

        const start = new Date(session.start_time).getTime();
        const end = session.end_time ? new Date(session.end_time).getTime() : Date.now();

        const query = `SELECT * FROM stream_events WHERE user_id = ? AND timestamp >= ? AND timestamp <= ? ORDER BY timestamp ASC`;
        return await this.db.all(query, [userId, start, end]);
    }

    async getGlobalSessionStats(userId) {
        const query = `
            SELECT 
                s.id,
                s.start_time,
                s.end_time,
                (SELECT GROUP_CONCAT(game, ' / ') FROM (SELECT DISTINCT game_name as game FROM stream_metrics_log WHERE session_id = s.id AND game_name IS NOT NULL)) as games,
                (SELECT GROUP_CONCAT(plat, ', ') FROM (SELECT DISTINCT platform as plat FROM stream_metrics_log WHERE session_id = s.id AND platform IS NOT NULL)) as platforms,
                MAX(m.true_viewer_count) as max_viewers,
                SUM(m.messages_count) as total_messages,
                AVG(m.active_chatters_count) as avg_chatters
            FROM stream_sessions s
            LEFT JOIN stream_metrics_log m ON m.session_id = s.id
            WHERE s.user_id = ?
            GROUP BY s.id
            ORDER BY s.start_time DESC
        `;
        return await this.db.all(query, [userId]);
    }

    async deleteStreamSession(sessionId, userId) {
        const query = `DELETE FROM stream_sessions WHERE id = ? AND user_id = ?`;
        await this.db.run(query, [sessionId, userId]);
        return true;
    }

    async getUserBots(userId) {
        const row = await this.db.get(`SELECT ignored_bots FROM users WHERE id = ?`, [userId]);
        try { return JSON.parse(row?.ignored_bots || '[]'); } catch (e) { return []; }
    }

    async updateUserBots(userId, botsArray) {
        await this.db.run(`UPDATE users SET ignored_bots = ? WHERE id = ?`, [JSON.stringify(botsArray), userId]);
        return true;
    }
}
module.exports = AnalyticsRepository;
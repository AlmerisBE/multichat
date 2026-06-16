class ActivityRepository {
    constructor(dbManager) {
        this.db = dbManager;
    }

    async logStreamEvent(userId, event) {
        const query = `INSERT INTO stream_events (user_id, platform, type, username, detail_text, timestamp) VALUES (?, ?, ?, ?, ?, ?)`;
        const result = await this.db.run(query, [userId, event.platform, event.type, event.username, event.detail_text, event.timestamp]);
        return result.lastID;
    }

    async getRecentEvents(userId, limit = 50) {
        const query = `SELECT * FROM stream_events WHERE user_id = ? ORDER BY timestamp DESC LIMIT ?`;
        return await this.db.all(query, [userId, limit]);
    }
}
module.exports = ActivityRepository;
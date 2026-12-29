const Logger = require('../../../core/utils/Logger');

class ChatRepository {
    constructor(dbManager) {
        this.db = dbManager;
        this.sessionCache = new Map();
        this.insertCounters = new Map();
        this.SESSION_CACHE_TTL_MS = 60 * 1000;
        this.MAX_MESSAGES_PER_SESSION = 500;
        this.PRUNE_EVERY_N_MESSAGES = 100;
    }

    invalidateSessionCache(userId) {
        this.sessionCache.delete(userId);
    }

    async _resolveLatestSessionId(userId) {
        const now = Date.now();
        const cached = this.sessionCache.get(userId);
        if (cached && (now - cached.ts) < this.SESSION_CACHE_TTL_MS) {
            return cached.sessionId;
        }

        const session = await this.db.get(`SELECT id FROM stream_sessions WHERE user_id = ? ORDER BY id DESC LIMIT 1`, [userId]);
        const sessionId = session ? session.id : null;
        this.sessionCache.set(userId, { sessionId, ts: now });
        return sessionId;
    }

    async pruneSessionMessages(sessionId, keepLimit = this.MAX_MESSAGES_PER_SESSION) {
        await this.db.run(
            `DELETE FROM chat_messages_log WHERE session_id = ? AND id NOT IN (SELECT id FROM chat_messages_log WHERE session_id = ? ORDER BY id DESC LIMIT ?)`,
            [sessionId, sessionId, keepLimit]
        );
    }

    async saveMessage(userId, msg) {
        try {
            const sessionId = await this._resolveLatestSessionId(userId);
            if (!sessionId) return;

            const query = `INSERT INTO chat_messages_log (session_id, platform, author, text, color, timestamp) VALUES (?, ?, ?, ?, ?, ?)`;
            await this.db.run(query, [
                sessionId,
                msg.platform,
                msg.author,
                msg.text || '',
                msg.color || null,
                msg.timestamp || Date.now()
            ]);

            const count = (this.insertCounters.get(sessionId) || 0) + 1;
            if (count >= this.PRUNE_EVERY_N_MESSAGES) {
                this.insertCounters.set(sessionId, 0);
                await this.pruneSessionMessages(sessionId);
            } else {
                this.insertCounters.set(sessionId, count);
            }
        } catch (err) {
            Logger.error("[ChatRepository] Erreur lors de la sauvegarde du message :", err.message);
        }
    }

    async getRecentMessages(userId, limit = 50) {
        try {
            const sessionId = await this._resolveLatestSessionId(userId);
            if (!sessionId) return [];

            const query = `
                SELECT platform, author, text, color, timestamp
                FROM chat_messages_log
                WHERE session_id = ?
                ORDER BY timestamp DESC
                LIMIT ?
            `;
            const rows = await this.db.all(query, [sessionId, limit]);

            return rows.reverse();
        } catch (err) {
            Logger.error("[ChatRepository] Erreur lors de la lecture de l'historique :", err.message);
            return [];
        }
    }
}

module.exports = ChatRepository;
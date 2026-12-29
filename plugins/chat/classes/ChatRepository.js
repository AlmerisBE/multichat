const Logger = require('../../../core/utils/Logger');

class ChatRepository {
    constructor(dbManager) {
        this.db = dbManager;
        this.sessionCache = new Map();
        this.insertCounters = new Map();
        this.SESSION_CACHE_TTL_MS = 60 * 1000;
        this.MAX_MESSAGES_PER_SESSION = 500;
        this.MAX_OFFAIR_MESSAGES = 100;
        this.OFFAIR_HISTORY_WINDOW_MS = 30 * 60 * 1000;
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

        // Ne rattache qu'à une session de stream réellement active (end_time IS NULL)
        const session = await this.db.get(
            `SELECT id FROM stream_sessions WHERE user_id = ? AND end_time IS NULL ORDER BY id DESC LIMIT 1`,
            [userId]
        );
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

    async pruneOffAirMessages(userId, keepLimit = this.MAX_OFFAIR_MESSAGES) {
        await this.db.run(
            `DELETE FROM chat_messages_log WHERE user_id = ? AND session_id IS NULL AND id NOT IN (SELECT id FROM chat_messages_log WHERE user_id = ? AND session_id IS NULL ORDER BY id DESC LIMIT ?)`,
            [userId, userId, keepLimit]
        );
    }

    async saveMessage(userId, msg) {
        try {
            const sessionId = await this._resolveLatestSessionId(userId);
            const isHighlight = msg.isHighlight ? 1 : 0;
            const metaJson = msg.meta ? JSON.stringify(msg.meta) : null;

            const query = `
                INSERT INTO chat_messages_log
                (user_id, session_id, platform, author, text, color, is_highlight, meta_json, timestamp)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            `;
            await this.db.run(query, [
                userId,
                sessionId,
                msg.platform,
                msg.author,
                msg.text || '',
                msg.color || null,
                isHighlight,
                metaJson,
                msg.timestamp || Date.now()
            ]);

            const counterKey = sessionId ? `session:${sessionId}` : `offair:${userId}`;
            const count = (this.insertCounters.get(counterKey) || 0) + 1;
            if (count >= this.PRUNE_EVERY_N_MESSAGES) {
                this.insertCounters.set(counterKey, 0);
                if (sessionId) {
                    await this.pruneSessionMessages(sessionId);
                } else {
                    await this.pruneOffAirMessages(userId);
                }
            } else {
                this.insertCounters.set(counterKey, count);
            }
        } catch (err) {
            Logger.error("[ChatRepository] Erreur lors de la sauvegarde du message :", err.message);
        }
    }

    _hydrateRow(row) {
        const msg = {
            platform: row.platform,
            author: row.author,
            text: row.text,
            color: row.color,
            timestamp: row.timestamp
        };
        if (row.is_highlight) {
            msg.isHighlight = true;
            if (row.meta_json) {
                try {
                    msg.meta = JSON.parse(row.meta_json);
                } catch (_) {}
            }
        }
        return msg;
    }

    async getRecentMessages(userId, limit = 50) {
        try {
            const sessionId = await this._resolveLatestSessionId(userId);

            if (sessionId) {
                const query = `
                    SELECT platform, author, text, color, is_highlight, meta_json, timestamp
                    FROM chat_messages_log
                    WHERE session_id = ?
                    ORDER BY timestamp DESC
                    LIMIT ?
                `;
                const rows = await this.db.all(query, [sessionId, limit]);
                return (rows || []).map((r) => this._hydrateRow(r)).reverse();
            }

            // Hors antenne : retourne uniquement le tampon récent (30 min) sans réafficher le live de la veille
            const minTimestamp = Date.now() - this.OFFAIR_HISTORY_WINDOW_MS;
            const offAirQuery = `
                SELECT platform, author, text, color, is_highlight, meta_json, timestamp
                FROM chat_messages_log
                WHERE user_id = ? AND session_id IS NULL AND timestamp >= ?
                ORDER BY timestamp DESC
                LIMIT ?
            `;
            const rows = await this.db.all(offAirQuery, [userId, minTimestamp, limit]);
            return (rows || []).map((r) => this._hydrateRow(r)).reverse();
        } catch (err) {
            Logger.error("[ChatRepository] Erreur lors de la lecture de l'historique :", err.message);
            return [];
        }
    }
}

module.exports = ChatRepository;
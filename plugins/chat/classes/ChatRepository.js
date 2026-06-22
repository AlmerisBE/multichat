class ChatRepository {
    constructor(dbManager) {
        this.db = dbManager;
    }

    async saveMessage(userId, msg) {
        try {
            // ⚡ On cherche la dernière session de stream de l'utilisateur
            const session = await this.db.get(`SELECT id FROM stream_sessions WHERE user_id = ? ORDER BY id DESC LIMIT 1`, [userId]);

            // S'il n'a jamais lancé de stream, on ne peut pas lier le message, donc on l'ignore (très rare)
            if (!session) return;

            const query = `INSERT INTO chat_messages_log (session_id, platform, author, text, color, timestamp) VALUES (?, ?, ?, ?, ?, ?)`;
            await this.db.run(query, [
                session.id,
                msg.platform,
                msg.author,
                msg.text || '',
                msg.color || null,
                msg.timestamp || Date.now()
            ]);
        } catch (err) {
            console.error("[ChatRepository] Erreur lors de la sauvegarde du message :", err.message);
        }
    }

    async getRecentMessages(userId, limit = 50) {
        try {
            const session = await this.db.get(`SELECT id FROM stream_sessions WHERE user_id = ? ORDER BY id DESC LIMIT 1`, [userId]);
            if (!session) return [];

            const query = `
                SELECT platform, author, text, color, timestamp 
                FROM chat_messages_log 
                WHERE session_id = ? 
                ORDER BY timestamp DESC 
                LIMIT ?
            `;
            const rows = await this.db.all(query, [session.id, limit]);

            // ⚡ On inverse le tableau pour l'afficher dans l'ordre chronologique (du plus vieux au plus récent)
            return rows.reverse();
        } catch (err) {
            console.error("[ChatRepository] Erreur lors de la lecture de l'historique :", err.message);
            return [];
        }
    }
}

module.exports = ChatRepository;
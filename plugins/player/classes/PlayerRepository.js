class PlayerRepository {
    constructor(dbManager) {
        this.db = dbManager;
    }

    async createPlayerConfig(userId, name, twitchChannel, ytPlaylistId) {
        const cleanName = typeof name === 'string' ? name.trim() : '';
        if (!cleanName) {
            throw new Error('Le nom de la configuration est requis.');
        }
        const crypto = require('crypto');
        const uuid = crypto.randomUUID();
        const query = `
            INSERT INTO player_configs (user_id, uuid, name, twitch_channel, youtube_playlist_id) 
            VALUES (?, ?, ?, ?, ?)
        `;
        const result = await this.db.run(query, [userId, uuid, cleanName, twitchChannel?.trim() || null, ytPlaylistId?.trim() || null]);
        return { id: result.lastID, uuid };
    }

    async getPlayerConfigsByUser(userId) {
        const query = `SELECT * FROM player_configs WHERE user_id = ? ORDER BY created_at DESC`;
        return await this.db.all(query, [userId]);
    }

    async getPlayerConfigByUuid(uuid) {
        const query = `SELECT * FROM player_configs WHERE uuid = ?`;
        return await this.db.get(query, [uuid]);
    }

    async deletePlayerConfig(userId, configId) {
        const query = `DELETE FROM player_configs WHERE user_id = ? AND id = ?`;
        await this.db.run(query, [userId, configId]);
        return true;
    }
}
module.exports = PlayerRepository;
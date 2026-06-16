class PlatformRepository {
    constructor(dbManager) {
        this.db = dbManager;
    }

    async saveTokens(userId, platform, tokens) {
        const query = `
            INSERT INTO oauth_tokens (user_id, platform, tokens_json, updated_at) 
            VALUES (?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(user_id, platform) DO UPDATE SET
                tokens_json = excluded.tokens_json,
                updated_at = CURRENT_TIMESTAMP
        `;
        await this.db.run(query, [userId, platform, JSON.stringify(tokens)]);
        return true;
    }

    async getTokens(userId, platform) {
        const query = `SELECT tokens_json FROM oauth_tokens WHERE user_id = ? AND platform = ? AND is_enabled = 1`;
        const row = await this.db.get(query, [userId, platform]);
        return row ? JSON.parse(row.tokens_json) : null;
    }

    async getPlatformOAuthConfig(userId, platform) {
        const query = `SELECT tokens_json, is_enabled FROM oauth_tokens WHERE user_id = ? AND platform = ?`;
        return await this.db.get(query, [userId, platform]);
    }

    async updatePlatformStatus(userId, platform, isEnabled) {
        const query = `
            INSERT INTO oauth_tokens (user_id, platform, tokens_json, is_enabled, updated_at)
            VALUES (?, ?, NULL, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(user_id, platform) DO UPDATE SET
                is_enabled = excluded.is_enabled,
                updated_at = CURRENT_TIMESTAMP
        `;
        await this.db.run(query, [userId, platform, isEnabled]);
        return true;
    }

    async getPlatformStatus(userId, platform) {
        const query = `SELECT is_enabled FROM oauth_tokens WHERE user_id = ? AND platform = ?`;
        const row = await this.db.get(query, [userId, platform]);
        return row ? row.is_enabled === 1 : false;
    }

    async deleteTokens(userId, platform) {
        const query = `DELETE FROM oauth_tokens WHERE user_id = ? AND platform = ?`;
        await this.db.run(query, [userId, platform]);
        return true;
    }
}
module.exports = PlatformRepository;
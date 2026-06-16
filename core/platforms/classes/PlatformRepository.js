class PlatformRepository {
    constructor(db) {
        this.db = db;
    }

    /**
     * Récupère les jetons d'accès d'une plateforme pour un utilisateur
     */
    async getTokens(userId, platform) {
        const row = await this.db.get(
            `SELECT tokens_json FROM user_platforms WHERE user_id = ? AND platform_name = ?`,
            [userId, platform]
        );
        if (row && row.tokens_json) {
            try {
                return JSON.parse(row.tokens_json);
            } catch (e) {
                return null;
            }
        }
        return null;
    }

    /**
     * Sauvegarde ou met à jour les jetons (Upsert)
     */
    async saveTokens(userId, platform, tokens) {
        const tokensJson = JSON.stringify(tokens);
        await this.db.run(
            `INSERT INTO user_platforms (user_id, platform_name, tokens_json, is_enabled)
             VALUES (?, ?, ?, 1)
             ON CONFLICT(user_id, platform_name) 
             DO UPDATE SET tokens_json = excluded.tokens_json`,
            [userId, platform, tokensJson]
        );
    }

    /**
     * Supprime les jetons et désactive la plateforme
     */
    async deleteTokens(userId, platform) {
        await this.db.run(
            `UPDATE user_platforms SET tokens_json = NULL, is_enabled = 0 WHERE user_id = ? AND platform_name = ?`,
            [userId, platform]
        );
    }

    /**
     * Active ou désactive manuellement une plateforme
     */
    async updatePlatformStatus(userId, platform, isEnabled) {
        await this.db.run(
            `UPDATE user_platforms SET is_enabled = ? WHERE user_id = ? AND platform_name = ?`,
            [isEnabled ? 1 : 0, userId, platform]
        );
    }

    /**
     * Récupère l'état complet (jetons et statut) pour le front-end
     */
    async getPlatformOAuthConfig(userId, platform) {
        return await this.db.get(
            `SELECT tokens_json, is_enabled FROM user_platforms WHERE user_id = ? AND platform_name = ?`,
            [userId, platform]
        );
    }
}

module.exports = PlatformRepository;
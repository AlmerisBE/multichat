class PlatformRepository {
    constructor(db) {
        this.db = db;
    }

    /**
     * Récupère les jetons d'accès d'une plateforme pour un utilisateur
     */
    async getTokens(userId, platform) {
        const row = await this.db.get(
            `SELECT tokens_json FROM oauth_tokens WHERE user_id = ? AND platform = ? AND is_enabled = 1`,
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
            `INSERT INTO oauth_tokens (user_id, platform, tokens_json, is_enabled, updated_at)
             VALUES (?, ?, ?, 1, CURRENT_TIMESTAMP)
             ON CONFLICT(user_id, platform) 
             DO UPDATE SET tokens_json = excluded.tokens_json, updated_at = CURRENT_TIMESTAMP`,
            [userId, platform, tokensJson]
        );
    }

    /**
     * Supprime purement et simplement les jetons et la liaison de la base
     */
    async deleteTokens(userId, platform) {
        await this.db.run(
            `DELETE FROM oauth_tokens WHERE user_id = ? AND platform = ?`,
            [userId, platform]
        );
    }

    /**
     * Active ou désactive manuellement la scrutation (sans supprimer les jetons)
     */
    async updatePlatformStatus(userId, platform, isEnabled) {
        await this.db.run(
            `INSERT INTO oauth_tokens (user_id, platform, tokens_json, is_enabled, updated_at)
             VALUES (?, ?, NULL, ?, CURRENT_TIMESTAMP)
             ON CONFLICT(user_id, platform) 
             DO UPDATE SET is_enabled = excluded.is_enabled, updated_at = CURRENT_TIMESTAMP`,
            [userId, platform, isEnabled ? 1 : 0]
        );
    }

    /**
     * Récupère l'état complet (jetons et statut) pour le front-end
     */
    async getPlatformOAuthConfig(userId, platform) {
        return await this.db.get(
            `SELECT tokens_json, is_enabled FROM oauth_tokens WHERE user_id = ? AND platform = ?`,
            [userId, platform]
        );
    }

    /**
     * Vérifie si la plateforme est activée
     */
    async getPlatformStatus(userId, platform) {
        const row = await this.db.get(
            `SELECT is_enabled FROM oauth_tokens WHERE user_id = ? AND platform = ?`,
            [userId, platform]
        );
        return row ? row.is_enabled === 1 : false;
    }
}

module.exports = PlatformRepository;
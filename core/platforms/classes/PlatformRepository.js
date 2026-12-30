class PlatformRepository {
    constructor(db) {
        this.db = db;
    }

    /**
     * Récupère les jetons d'accès d'une plateforme dont les directs sont actifs (is_enabled = 1)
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
     * Récupère les jetons stockés même lorsque les directs sont en pause (is_enabled = 0),
     * afin de préserver les Clips/Shorts de la Régie OBS et le refresh_token lors d'une ré-association.
     */
    async getStoredTokens(userId, platform) {
        const row = await this.db.get(
            `SELECT tokens_json FROM oauth_tokens WHERE user_id = ? AND platform = ?`,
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
     * Sauvegarde ou met à jour les jetons (Upsert).
     * - Par défaut (nouvelle liaison OAuth), réactive is_enabled = 1 et efface auth_error.
     * - Si options.preserveEnabled === true (rafraîchissement automatique en arrière-plan), conserve l'état de pause actuel.
     */
    async saveTokens(userId, platform, tokens, options = {}) {
        const cleanTokens = { ...(tokens || {}) };
        delete cleanTokens.auth_error;
        const tokensJson = JSON.stringify(cleanTokens);
        const preserveEnabled = Boolean(options && options.preserveEnabled);

        try {
            if (preserveEnabled) {
                await this.db.run(
                    `INSERT INTO oauth_tokens (user_id, platform, tokens_json, is_enabled, auth_error, updated_at)
                     VALUES (?, ?, ?, 1, NULL, CURRENT_TIMESTAMP)
                     ON CONFLICT(user_id, platform) 
                     DO UPDATE SET tokens_json = excluded.tokens_json, auth_error = NULL, updated_at = CURRENT_TIMESTAMP`,
                    [userId, platform, tokensJson]
                );
            } else {
                await this.db.run(
                    `INSERT INTO oauth_tokens (user_id, platform, tokens_json, is_enabled, auth_error, updated_at)
                     VALUES (?, ?, ?, 1, NULL, CURRENT_TIMESTAMP)
                     ON CONFLICT(user_id, platform) 
                     DO UPDATE SET tokens_json = excluded.tokens_json, is_enabled = 1, auth_error = NULL, updated_at = CURRENT_TIMESTAMP`,
                    [userId, platform, tokensJson]
                );
            }
        } catch (_) {
            // Rétrocompatibilité si la migration 020 n'est pas chargée dans un test unitaire isolé
            const updateClause = preserveEnabled
                ? `tokens_json = excluded.tokens_json, updated_at = CURRENT_TIMESTAMP`
                : `tokens_json = excluded.tokens_json, is_enabled = 1, updated_at = CURRENT_TIMESTAMP`;
            await this.db.run(
                `INSERT INTO oauth_tokens (user_id, platform, tokens_json, is_enabled, updated_at)
                 VALUES (?, ?, ?, 1, CURRENT_TIMESTAMP)
                 ON CONFLICT(user_id, platform) 
                 DO UPDATE SET ${updateClause}`,
                [userId, platform, tokensJson]
            );
        }
    }

    /**
     * Enregistre ou efface une erreur d'authentification OAuth (ex: invalid_grant, jeton révoqué)
     */
    async markAuthError(userId, platform, errorCode = null) {
        if (!userId || !platform) return;
        try {
            await this.db.run(
                `UPDATE oauth_tokens SET auth_error = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND platform = ?`,
                [errorCode, userId, platform]
            );
        } catch (_) {}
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
     * Active ou met en pause le suivi des directs (sans supprimer les jetons ni couper la Régie OBS)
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
     * Récupère l'état complet (jetons, statut de pause, options et erreur éventuelle) pour le front-end
     */
    async getPlatformOAuthConfig(userId, platform) {
        try {
            return await this.db.get(
                `SELECT tokens_json, is_enabled, settings_json, auth_error FROM oauth_tokens WHERE user_id = ? AND platform = ?`,
                [userId, platform]
            );
        } catch (_) {
            return await this.db.get(
                `SELECT tokens_json, is_enabled FROM oauth_tokens WHERE user_id = ? AND platform = ?`,
                [userId, platform]
            );
        }
    }

    /**
     * Récupère les réglages spécifiques d'une plateforme (ex: targetHours pour le Quota Pacer YouTube)
     */
    async getPlatformSettings(userId, platform) {
        try {
            const row = await this.db.get(
                `SELECT settings_json FROM oauth_tokens WHERE user_id = ? AND platform = ?`,
                [userId, platform]
            );
            if (row && row.settings_json) {
                return JSON.parse(row.settings_json);
            }
        } catch (_) {}
        return {};
    }

    /**
     * Met à jour partiellement les réglages JSON d'une plateforme
     */
    async updatePlatformSettings(userId, platform, partialSettings = {}) {
        const current = await this.getPlatformSettings(userId, platform);
        const merged = { ...current, ...(partialSettings || {}) };
        const jsonStr = JSON.stringify(merged);
        await this.db.run(
            `INSERT INTO oauth_tokens (user_id, platform, tokens_json, is_enabled, settings_json, updated_at)
             VALUES (?, ?, NULL, 1, ?, CURRENT_TIMESTAMP)
             ON CONFLICT(user_id, platform)
             DO UPDATE SET settings_json = excluded.settings_json, updated_at = CURRENT_TIMESTAMP`,
            [userId, platform, jsonStr]
        );
        return merged;
    }

    /**
     * Vérifie si le suivi des directs de la plateforme est actif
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
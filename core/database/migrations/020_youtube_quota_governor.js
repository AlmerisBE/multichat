module.exports = {
    up: async (run) => {
        await run(`
            CREATE TABLE IF NOT EXISTS youtube_quota_usage (
                quota_date TEXT PRIMARY KEY,
                units_used INTEGER DEFAULT 0,
                calls_breakdown_json TEXT DEFAULT '{}',
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        `);

        try {
            await run(`ALTER TABLE oauth_tokens ADD COLUMN settings_json TEXT DEFAULT '{}'`);
        } catch (_) {
            // Colonne déjà existante
        }

        try {
            await run(`ALTER TABLE oauth_tokens ADD COLUMN auth_error TEXT DEFAULT NULL`);
        } catch (_) {
            // Colonne déjà existante
        }
    }
};

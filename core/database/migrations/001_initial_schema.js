module.exports = {
    up: async (run) => {
        await run(`CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
        await run(`CREATE TABLE IF NOT EXISTS oauth_tokens (user_id INTEGER, platform TEXT, tokens_json TEXT, is_enabled INTEGER DEFAULT 1, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (user_id, platform), FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)`);
        await run(`CREATE TABLE IF NOT EXISTS stream_events (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, platform TEXT, type TEXT, username TEXT, detail_text TEXT, timestamp INTEGER, FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)`);
        await run(`CREATE TABLE IF NOT EXISTS player_configs (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, uuid TEXT UNIQUE NOT NULL, name TEXT NOT NULL, twitch_channel TEXT, youtube_playlist_id TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE, UNIQUE(user_id, name))`);
        await run(`CREATE TABLE IF NOT EXISTS stream_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, start_time DATETIME DEFAULT CURRENT_TIMESTAMP, end_time DATETIME, is_premium_analysis INTEGER DEFAULT 0, FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)`);
        
        // La table log SANS la colonne media_played_count (comme à l'origine)
        await run(`CREATE TABLE IF NOT EXISTS stream_metrics_log (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id INTEGER, timestamp DATETIME DEFAULT CURRENT_TIMESTAMP, platform TEXT, game_name TEXT, true_viewer_count INTEGER DEFAULT 0, active_chatters_count INTEGER DEFAULT 0, messages_count INTEGER DEFAULT 0, FOREIGN KEY (session_id) REFERENCES stream_sessions(id) ON DELETE CASCADE)`);
    }
};
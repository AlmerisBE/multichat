module.exports = {
    up: async (run) => {
        await run(`
            CREATE TABLE IF NOT EXISTS stream_schedule (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER,
                start_time DATETIME NOT NULL,
                duration_minutes INTEGER DEFAULT 120,
                game_name TEXT,
                platforms TEXT DEFAULT '[]',
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            )
        `);
    }
};
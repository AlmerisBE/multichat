module.exports = {
    up: async (run) => {
        await run(`
            CREATE TABLE IF NOT EXISTS overlays (
                id INTEGER PRIMARY KEY AUTOINCREMENT, 
                user_id INTEGER, 
                uuid TEXT UNIQUE NOT NULL, 
                name TEXT NOT NULL, 
                type TEXT NOT NULL, 
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP, 
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE, 
                UNIQUE(user_id, name)
            )
        `);
    }
};
module.exports = {
    up: async (run) => {
        await run(`
            CREATE TABLE IF NOT EXISTS chat_messages_log (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id INTEGER,
                platform TEXT NOT NULL,
                author TEXT NOT NULL,
                text TEXT,
                color TEXT,
                timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (session_id) REFERENCES stream_sessions(id) ON DELETE CASCADE
            )
        `);

        // Création d'un index pour accélérer les requêtes de restauration lors du chargement du dashboard
        await run(`CREATE INDEX IF NOT EXISTS idx_chat_log_session ON chat_messages_log(session_id)`);
    }
};
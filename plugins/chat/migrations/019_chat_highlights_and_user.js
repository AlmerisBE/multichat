module.exports = {
    up: async (run) => {
        await run(`ALTER TABLE chat_messages_log ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE CASCADE`);
        await run(`ALTER TABLE chat_messages_log ADD COLUMN is_highlight INTEGER DEFAULT 0`);
        await run(`ALTER TABLE chat_messages_log ADD COLUMN meta_json TEXT DEFAULT NULL`);
        await run(`CREATE INDEX IF NOT EXISTS idx_chat_log_user_ts ON chat_messages_log(user_id, session_id, timestamp DESC)`);
    }
};

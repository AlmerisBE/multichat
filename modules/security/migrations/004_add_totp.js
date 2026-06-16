module.exports = {
    up: async (run) => {
        await run(`ALTER TABLE users ADD COLUMN totp_secret TEXT DEFAULT NULL`);
        await run(`ALTER TABLE users ADD COLUMN is_totp_enabled INTEGER DEFAULT 0`);
    }
};
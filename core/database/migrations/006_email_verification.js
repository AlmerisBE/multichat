module.exports = {
    up: async (run) => {
        await run(`ALTER TABLE users ADD COLUMN verification_token TEXT DEFAULT NULL`);
        await run(`ALTER TABLE users ADD COLUMN is_verified INTEGER DEFAULT 0`); // 0 = non vérifié, 1 = vérifié
    }
};
module.exports = {
    up: async (run) => {
        await run(`ALTER TABLE users ADD COLUMN reset_token TEXT DEFAULT NULL`);
        await run(`ALTER TABLE users ADD COLUMN reset_expires INTEGER DEFAULT NULL`);
    }
};
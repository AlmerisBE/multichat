module.exports = {
    up: async (run) => {
        await run(`ALTER TABLE users ADD COLUMN ignored_bots TEXT DEFAULT '[]'`);
    }
};
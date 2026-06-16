module.exports = {
    up: async (run) => {
        await run(`ALTER TABLE users ADD COLUMN pending_email TEXT DEFAULT NULL`);
        await run(`ALTER TABLE users ADD COLUMN verification_expires INTEGER DEFAULT NULL`);
    }
};
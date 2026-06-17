module.exports = {
    up: async (run) => {
        await run(`ALTER TABLE stream_schedule ADD COLUMN episode TEXT DEFAULT ''`);
        await run(`ALTER TABLE stream_schedule ADD COLUMN difficulty TEXT DEFAULT ''`);
        await run(`ALTER TABLE stream_schedule ADD COLUMN objective TEXT DEFAULT ''`);
    }
};
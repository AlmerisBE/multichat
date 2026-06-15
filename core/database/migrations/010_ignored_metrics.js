module.exports = {
    up: async (run) => {
        await run(`ALTER TABLE stream_metrics_log ADD COLUMN ignored_chatters_count INTEGER DEFAULT 0`);
        await run(`ALTER TABLE stream_metrics_log ADD COLUMN ignored_messages_count INTEGER DEFAULT 0`);
    }
};
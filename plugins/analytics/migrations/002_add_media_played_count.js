module.exports = {
    up: async (run) => {
        // Ajout de la nouvelle colonne sans détruire la table
        await run(`ALTER TABLE stream_metrics_log ADD COLUMN media_played_count INTEGER DEFAULT 0`);
    }
};
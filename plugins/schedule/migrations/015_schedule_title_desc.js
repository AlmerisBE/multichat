module.exports = {
    up: async (run) => {
        // Ajout des colonnes titre et description
        await run(`ALTER TABLE stream_schedule ADD COLUMN title TEXT DEFAULT ''`);
        await run(`ALTER TABLE stream_schedule ADD COLUMN description TEXT DEFAULT ''`);
    }
};
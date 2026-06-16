module.exports = {
    up: async (run) => {
        // Ajout d'une clé de sécurité unique par utilisateur
        await run(`ALTER TABLE users ADD COLUMN widget_key TEXT DEFAULT NULL`);
    }
};
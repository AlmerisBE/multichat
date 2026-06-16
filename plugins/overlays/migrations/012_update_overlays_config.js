module.exports = {
    up: async (run) => {
        // Ajout des colonnes pour lier l'écran à un modèle et stocker ses réglages
        await run(`ALTER TABLE overlays ADD COLUMN template_name TEXT DEFAULT NULL`);
        await run(`ALTER TABLE overlays ADD COLUMN pack_name TEXT DEFAULT 'default'`);
        await run(`ALTER TABLE overlays ADD COLUMN settings_json TEXT DEFAULT '{}'`);
    }
};
const path = require('path');
const db = require('../core/DatabaseManager');
const widgetMediaManager = require('../core/WidgetMediaManager');

module.exports = (router, context, isAuthenticated) => {
    // 🔓 ROUTES PUBLIQUES
    router.get('/widget/player/:uuid', async (req, res) => {
        try {
            const config = await db.getPlayerConfigByUuid(req.params.uuid);
            if (!config) return res.status(404).send("Configuration de player introuvable ou invalide.");
            res.sendFile(path.join(__dirname, '../public/player.html'));
        } catch (err) {
            res.status(500).send("Erreur serveur.");
        }
    });
    
    router.get('/api/widget/media/:uuid', async (req, res) => {
        try {
            const config = await db.getPlayerConfigByUuid(req.params.uuid);
            if (!config) return res.status(404).json({ error: "Invalide" });

            const media = await widgetMediaManager.fetchMediaForConfig(config);
            res.json(media);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });
};
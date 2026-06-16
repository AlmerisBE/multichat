class OverlaysController {
    constructor(context) {
        this.context = context;
        this.db = context.db;
    }

    async getOverlays(req, res) {
        try { res.json(await this.db.getOverlaysByUser(req.session.userId)); }
        catch (err) { res.status(500).json({ error: err.message }); }
    }

    async createOverlay(req, res) {
        try {
            const { name, type } = req.body;
            if (!name || !type) return res.status(400).json({ error: "Champs requis manquants." });

            const result = await this.db.createOverlay(req.session.userId, name, type);
            res.json({ success: true, ...result });
        } catch (err) {
            res.status(err.message.includes('UNIQUE') ? 400 : 500).json({ error: err.message });
        }
    }

    async deleteOverlay(req, res) {
        try {
            await this.db.deleteOverlay(req.session.userId, req.params.id);
            res.json({ success: true });
        } catch (err) { res.status(500).json({ error: err.message }); }
    }
}
module.exports = OverlaysController;
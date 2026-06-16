const crypto = require('crypto');
const TemplateManager = require('./TemplateManager'); // ⚡ Import du nouveau manager

class OverlaysController {
    constructor(context) {
        this.context = context;
        this.db = context.db;
        this.templateManager = new TemplateManager(); // ⚡ Instanciation
    }

    // --- 1. GESTION DES TEMPLATES ---

    async getTemplates(req, res) {
        try {
            // ⚡ Le contrôleur délègue la logique métier
            const templates = this.templateManager.getAvailableTemplates();
            res.json(templates);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    }

    // --- 2. GESTION DES ÉCRANS (CRUD) ---

    async getOverlays(req, res) {
        try {
            const query = `SELECT * FROM overlays WHERE user_id = ? ORDER BY created_at DESC`;
            const overlays = await this.db.all(query, [req.session.userId]);
            res.json(overlays);
        }
        catch (err) { res.status(500).json({ error: err.message }); }
    }

    async createOverlay(req, res) {
        try {
            const { name, type } = req.body;
            if (!name || !type) return res.status(400).json({ error: "Champs requis manquants." });

            const uuid = crypto.randomUUID();
            const query = `INSERT INTO overlays (user_id, uuid, name, type) VALUES (?, ?, ?, ?)`;

            const result = await this.db.run(query, [req.session.userId, uuid, name.trim(), type]);
            res.json({ success: true, id: result.lastID, uuid });
        } catch (err) {
            res.status(err.message.includes('UNIQUE') ? 400 : 500).json({ error: err.message });
        }
    }

    async updateOverlayConfig(req, res) {
        try {
            const overlayId = req.params.id;
            const { template_name, pack_name, settings } = req.body;

            const settingsJson = JSON.stringify(settings || {});

            const query = `UPDATE overlays SET template_name = ?, pack_name = ?, settings_json = ? WHERE id = ? AND user_id = ?`;
            await this.db.run(query, [template_name, pack_name, settingsJson, overlayId, req.session.userId]);

            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    }

    async deleteOverlay(req, res) {
        try {
            const query = `DELETE FROM overlays WHERE user_id = ? AND id = ?`;
            await this.db.run(query, [req.session.userId, req.params.id]);
            res.json({ success: true });
        } catch (err) { res.status(500).json({ error: err.message }); }
    }
}

module.exports = OverlaysController;
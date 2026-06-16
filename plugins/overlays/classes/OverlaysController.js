const crypto = require('crypto');

class OverlaysController {
    constructor(context) {
        this.context = context;
        this.db = context.db; // Pointe vers l'instance de DatabaseManager
    }

    async getOverlays(req, res) {
        try {
            // ⚡ La requête vit désormais dans le module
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

            // ⚡ Utilisation de notre nouvelle méthode générique "run"
            const result = await this.db.run(query, [req.session.userId, uuid, name.trim(), type]);

            // result.lastID est fourni nativement par notre wrapper de promesse
            res.json({ success: true, id: result.lastID, uuid });
        } catch (err) {
            res.status(err.message.includes('UNIQUE') ? 400 : 500).json({ error: err.message });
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
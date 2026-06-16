const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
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

    // Récupère un seul écran pour l'éditeur
    async getOverlayById(req, res) {
        try {
            const overlay = await this.db.get(`SELECT * FROM overlays WHERE id = ? AND user_id = ?`, [req.params.id, req.session.userId]);
            if (!overlay) return res.status(404).json({ error: "Écran introuvable." });
            res.json(overlay);
        } catch (err) { res.status(500).json({ error: err.message }); }
    }

    // 🌐 ROUTE PUBLIQUE OBS : Génère et sert le fichier HTML final du modèle
    async serveWidget(req, res) {
        try {
            const overlay = await this.db.get(`SELECT * FROM overlays WHERE uuid = ?`, [req.params.uuid]);
            if (!overlay) return res.status(404).send("Écran introuvable.");

            // On récupère la clé dans tous les cas (l'Iframe en a besoin pour les WebSockets)
            const ownerKey = await this.db.getOrGenerateWidgetKey(overlay.user_id);

            // Vérification de la clé (Sauf en mode preview depuis l'éditeur)
            if (!req.query.preview) {
                if (req.query.key !== ownerKey) {
                    return res.status(403).send("Accès refusé. Clé de diffusion invalide.");
                }
            }

            const templateName = req.query.preview || overlay.template_name;
            if (!templateName) return res.status(404).send("Écran non configuré.");

            const templatePath = path.join(__dirname, '../templates', templateName, 'index.html');
            if (!fs.existsSync(templatePath)) return res.status(404).send("Fichier de modèle introuvable.");

            let html = fs.readFileSync(templatePath, 'utf8');

            // ⚡ INJECTION MULTIPLE : Réglages Utilisateur + Variables Système (Clé)
            const settingsScript = `<script>
                window.FOCAL_SETTINGS = ${overlay.settings_json || '{}'};
                window.FOCAL_SYSTEM = { widgetKey: '${ownerKey}' };
            </script>`;
            html = html.replace('</head>', `${settingsScript}</head>`);

            res.send(html);
        } catch (err) {
            // On loggue l'erreur exacte dans le terminal pour faciliter le débogage futur !
            console.error("[OverlaysController] Erreur serveWidget :", err);
            res.status(500).send("Erreur serveur.");
        }
    }
}

module.exports = OverlaysController;
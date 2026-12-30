const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const TemplateManager = require('./TemplateManager');
const UserRepository = require('../../../core/auth/classes/UserRepository');

const ALLOWED_OVERLAY_TYPES = new Set(['starting', 'brb', 'chatting', 'ending']);
const DEFAULT_TEMPLATE_BY_TYPE = {
    starting: 'default-starting',
    brb: 'neon-brb',
    ending: 'default-ending',
    chatting: 'widget-chat'
};

class OverlaysController {
    constructor(context) {
        this.context = context;
        this.db = context.db;
        this.templateManager = new TemplateManager();
        this.userRepo = new UserRepository(context.db);
    }

    _findTemplate(templateId) {
        if (!templateId || typeof templateId !== 'string') return null;
        const available = this.templateManager.getAvailableTemplates();
        return available.find((t) => t.id === templateId || t.folder === templateId) || null;
    }

    _extractDefaultSettings(template) {
        const defaults = {};
        if (!template || !Array.isArray(template.fields)) return defaults;
        for (const field of template.fields) {
            if (field && field.key && field.default !== undefined) {
                defaults[field.key] = field.default;
            }
        }
        return defaults;
    }

    async getTemplates(req, res) {
        try {
            const templates = this.templateManager.getAvailableTemplates();
            res.json(templates);
        } catch (err) { res.status(500).json({ error: err.message }); }
    }

    async getOverlays(req, res) {
        try {
            const query = `SELECT * FROM overlays WHERE user_id = ? ORDER BY created_at DESC`;
            const overlays = await this.db.all(query, [req.session.userId]);
            res.json(overlays);
        } catch (err) { res.status(500).json({ error: err.message }); }
    }

    async createOverlay(req, res) {
        try {
            const cleanName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
            const type = typeof req.body?.type === 'string' ? req.body.type.trim().toLowerCase() : '';

            if (!cleanName || !type) {
                return res.status(400).json({ error: "Champs requis manquants." });
            }
            if (!ALLOWED_OVERLAY_TYPES.has(type)) {
                return res.status(400).json({ error: "Type d'écran invalide." });
            }

            // Pré-attribution automatique du modèle par défaut compatible pour éviter tout 404 dans OBS
            const preferredTemplateId = DEFAULT_TEMPLATE_BY_TYPE[type];
            const defaultTpl = this._findTemplate(preferredTemplateId);
            const templateName = defaultTpl ? (defaultTpl.folder || defaultTpl.id) : null;
            const defaultSettings = this._extractDefaultSettings(defaultTpl);

            const uuid = crypto.randomUUID();
            const query = `
                INSERT INTO overlays (user_id, uuid, name, type, template_name, pack_name, settings_json)
                VALUES (?, ?, ?, ?, ?, 'default', ?)
            `;
            const result = await this.db.run(query, [
                req.session.userId,
                uuid,
                cleanName,
                type,
                templateName,
                JSON.stringify(defaultSettings)
            ]);
            res.json({ success: true, id: result.lastID, uuid, template_name: templateName });
        } catch (err) {
            res.status(err.message.includes('UNIQUE') ? 400 : 500).json({ error: err.message });
        }
    }

    async updateOverlayConfig(req, res) {
        try {
            const overlayId = req.params.id;
            const { template_name, pack_name, settings } = req.body || {};

            const existing = await this.db.get(
                `SELECT id, uuid, type FROM overlays WHERE id = ? AND user_id = ?`,
                [overlayId, req.session.userId]
            );
            if (!existing) {
                return res.status(404).json({ error: "Écran introuvable." });
            }

            if (typeof template_name !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(template_name)) {
                return res.status(400).json({ error: "Modèle visuel requis ou invalide." });
            }

            const tpl = this._findTemplate(template_name);
            if (!tpl) {
                return res.status(400).json({ error: "Modèle visuel introuvable." });
            }

            const resolvedFolder = tpl.folder || tpl.id;
            const defaultSettings = this._extractDefaultSettings(tpl);
            const rawSettings = (settings && typeof settings === 'object' && !Array.isArray(settings))
                ? settings
                : {};

            // Ne conserve que les clés déclarées par le modèle actif (+ valeurs par défaut manquantes)
            const allowedKeys = new Set((tpl.fields || []).map((f) => f.key));
            const cleanSettings = { ...defaultSettings };
            for (const [k, v] of Object.entries(rawSettings)) {
                if (allowedKeys.size === 0 || allowedKeys.has(k)) {
                    cleanSettings[k] = v;
                }
            }

            const settingsJson = JSON.stringify(cleanSettings);
            const safePack = typeof pack_name === 'string' && pack_name.trim() ? pack_name.trim() : 'default';
            const query = `UPDATE overlays SET template_name = ?, pack_name = ?, settings_json = ? WHERE id = ? AND user_id = ?`;
            await this.db.run(query, [resolvedFolder, safePack, settingsJson, overlayId, req.session.userId]);

            // Diffusion temps réel vers OBS Studio (mise à jour à chaud sans recharger manuellement la source)
            if (this.context?.sockets && typeof this.context.sockets.broadcastOverlayUpdate === 'function') {
                this.context.sockets.broadcastOverlayUpdate(req.session.userId, {
                    uuid: existing.uuid,
                    template_name: resolvedFolder,
                    settings: cleanSettings
                });
            }

            res.json({ success: true, template_name: resolvedFolder, settings: cleanSettings });
        } catch (err) { res.status(500).json({ error: err.message }); }
    }

    async deleteOverlay(req, res) {
        try {
            const query = `DELETE FROM overlays WHERE user_id = ? AND id = ?`;
            await this.db.run(query, [req.session.userId, req.params.id]);
            res.json({ success: true });
        } catch (err) { res.status(500).json({ error: err.message }); }
    }

    async getOverlayById(req, res) {
        try {
            const overlay = await this.db.get(`SELECT * FROM overlays WHERE id = ? AND user_id = ?`, [req.params.id, req.session.userId]);
            if (!overlay) return res.status(404).json({ error: "Écran introuvable." });
            res.json(overlay);
        } catch (err) { res.status(500).json({ error: err.message }); }
    }

    async serveWidget(req, res) {
        try {
            const overlay = await this.db.get(`SELECT * FROM overlays WHERE uuid = ?`, [req.params.uuid]);
            if (!overlay) return res.status(404).send("Écran introuvable.");

            const owner = await this.userRepo.getUserByIdForAuth(overlay.user_id);
            if (!owner || owner.is_banned === 1) {
                return res.status(403).send("Accès refusé. Compte suspendu.");
            }

            const ownerKey = owner.widget_key || await this.userRepo.getOrGenerateWidgetKey(overlay.user_id);
            const isPreview = Boolean(req.query.preview);

            if (isPreview) {
                if (!req.session || req.session.userId !== overlay.user_id) {
                    return res.status(403).send("Accès refusé. Session propriétaire requise pour l'aperçu.");
                }
            } else if (req.query.key !== ownerKey) {
                return res.status(403).send("Accès refusé. Clé de diffusion invalide.");
            }

            const requestedTemplate = req.query.preview || overlay.template_name;
            if (!requestedTemplate) return res.status(404).send("Écran non configuré.");
            if (!/^[a-zA-Z0-9_-]+$/.test(requestedTemplate)) {
                return res.status(400).send("Nom de modèle invalide.");
            }

            const tpl = this._findTemplate(requestedTemplate);
            const resolvedFolder = tpl ? (tpl.folder || requestedTemplate) : requestedTemplate;

            const templatesRoot = path.resolve(__dirname, '../templates');
            const templatePath = path.resolve(templatesRoot, resolvedFolder, 'index.html');
            if (!templatePath.startsWith(templatesRoot + path.sep) || !fs.existsSync(templatePath)) {
                return res.status(404).send("Fichier de modèle introuvable.");
            }

            let parsedSettings = {};
            try {
                parsedSettings = JSON.parse(overlay.settings_json || '{}');
            } catch (_) {
                parsedSettings = {};
            }

            const defaultSettings = this._extractDefaultSettings(tpl);
            const effectiveSettings = (isPreview && requestedTemplate !== overlay.template_name)
                ? defaultSettings
                : { ...defaultSettings, ...parsedSettings };

            const safeSettingsJson = JSON.stringify(effectiveSettings).replace(/</g, '\\u003c');
            const safeSystemJson = JSON.stringify({
                widgetKey: ownerKey,
                overlayUuid: overlay.uuid,
                templateName: resolvedFolder,
                isPreview
            }).replace(/</g, '\\u003c');

            let html = fs.readFileSync(templatePath, 'utf8');
            const settingsScript = `<script>
                window.FOCAL_SETTINGS = ${safeSettingsJson};
                window.FOCAL_SYSTEM = ${safeSystemJson};
            </script>`;
            html = html.replace('</head>', `${settingsScript}</head>`);

            if (!isPreview) {
                const obsBridgeScript = `<script>
                (function() {
                    if (!window.obsstudio || typeof window.io !== 'function') return;
                    const _origIo = window.io;
                    const wrappedIo = function() {
                        const sock = _origIo.apply(this, arguments);
                        let bound = false;
                        sock.on('connect', function() {
                            if (!bound) {
                                bound = true;
                                window.addEventListener('obsStreamingStarted', function() { sock.emit('obs-streaming-state', { streaming: true }); });
                                window.addEventListener('obsStreamingStopped', function() { sock.emit('obs-streaming-state', { streaming: false }); });
                            }
                            if (typeof window.obsstudio.getStatus === 'function') {
                                try {
                                    window.obsstudio.getStatus(function(st) {
                                        if (st && st.streaming) sock.emit('obs-streaming-state', { streaming: true });
                                    });
                                } catch (_) {}
                            }
                        });
                        return sock;
                    };
                    Object.assign(wrappedIo, _origIo);
                    window.io = wrappedIo;
                })();
                </script>`;
                html = html.replace('/socket.io/socket.io.js"></script>', `/socket.io/socket.io.js"></script>${obsBridgeScript}`);
            }

            res.send(html);
        } catch (err) {
            console.error("[OverlaysController] Erreur serveWidget :", err);
            res.status(500).send("Erreur serveur.");
        }
    }
}

module.exports = OverlaysController;
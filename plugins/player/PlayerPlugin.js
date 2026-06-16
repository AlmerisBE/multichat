const BasePlugin = require('../../core/plugins/BasePlugin');
const PlayerController = require('./classes/PlayerController');
const PlayerDispatcher = require('./classes/PlayerDispatcher');
const express = require('express');
const path = require('path');

class PlayerPlugin extends BasePlugin {
    constructor(context) {
        super(context);
        this.dispatcher = new PlayerDispatcher(this.context);
    }

    registerRoutes(router, isAuthenticated, requirePermission) {
        const controller = new PlayerController(this.context, this.dispatcher);
        const HtmlRenderer = require('../../core/utils/HtmlRenderer'); // ⚡ Import ajouté

        router.use('/assets/player', express.static(path.join(__dirname, 'public')));

        // --- 🔒 Vues ---
        // ⚡ Remplacement pour l'interface d'administration
        router.get('/player-admin', isAuthenticated, requirePermission('basic_features'), HtmlRenderer.generate(path.join(__dirname, 'public/player-admin.html')));

        router.get('/widget/player/:uuid', async (req, res) => {
            const config = await this.context.db.getPlayerConfigByUuid(req.params.uuid);
            if (!config) return res.status(404).send("Invalide.");
            // ⚡ Remplacement pour le widget OBS
            HtmlRenderer.serve(res, path.join(__dirname, 'public/player.html'));
        });

        // --- 🔒 API REST (Inchangé) ---
        router.get('/api/players', isAuthenticated, requirePermission('basic_features'), (req, res) => controller.getPlayers(req, res));
        router.post('/api/players', isAuthenticated, requirePermission('basic_features'), (req, res) => controller.createPlayer(req, res));
        router.delete('/api/players/:id', isAuthenticated, requirePermission('basic_features'), (req, res) => controller.deletePlayer(req, res));

        // --- 🌐 OBS Public API (Inchangé) ---
        router.get('/api/widget/media/:uuid', (req, res) => controller.getWidgetMedia(req, res));
        router.post('/api/widget/track/:uuid', express.json(), (req, res) => controller.trackMedia(req, res));
    }

    getManifest() {
        return {
            id: 'player-admin', name: 'Régie OBS', icon: '🎬', path: '/player-admin',
            description: 'Configurez vos sources médias (Twitch, YouTube) et générez les liens de vos widgets automatiques pour OBS Studio.',
            actionText: 'Gérer la régie', requiredPermission: 'basic_features',
            category: 'Overlays OBS', categoryOrder: 25, order: 1
        };
    }
}
module.exports = PlayerPlugin;
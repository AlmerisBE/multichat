const BasePlugin = require('../../core/plugins/BasePlugin');
const PlayerController = require('./classes/PlayerController');
const PlayerDispatcher = require('./classes/PlayerDispatcher');
const PlayerRepository = require('./classes/PlayerRepository');
const express = require('express');
const path = require('path');

class PlayerPlugin extends BasePlugin {
    constructor(context) {
        super(context);
        this.dispatcher = new PlayerDispatcher(this.context);
        // ⚡ Instanciation
        this.playerRepo = new PlayerRepository(this.context.db);
    }

    registerRoutes(router, isAuthenticated, requirePermission) {
        const controller = new PlayerController(this.context, this.dispatcher);
        const HtmlRenderer = require('../../core/utils/HtmlRenderer');

        router.use('/assets/player', express.static(path.join(__dirname, 'public')));

        router.get('/player-admin', isAuthenticated, requirePermission('basic_features'), HtmlRenderer.generate(path.join(__dirname, 'public/player-admin.html')));

        router.get('/widget/player/:uuid', async (req, res) => {
            try {
                const config = await this.playerRepo.getPlayerConfigByUuid(req.params.uuid);
                if (!config) return res.status(404).send("Invalide.");

                if (!(await controller.authorizeWidgetRequest(req, res, config, false))) return;

                HtmlRenderer.serve(res, path.join(__dirname, 'public/player.html'));
            } catch (err) {
                res.status(500).send("Erreur serveur.");
            }
        });

        router.get('/api/players', isAuthenticated, requirePermission('basic_features'), (req, res) => controller.getPlayers(req, res));
        router.post('/api/players', isAuthenticated, requirePermission('basic_features'), (req, res) => controller.createPlayer(req, res));
        router.delete('/api/players/:id', isAuthenticated, requirePermission('basic_features'), (req, res) => controller.deletePlayer(req, res));
        router.get('/api/widget/media/:uuid', (req, res) => controller.getWidgetMedia(req, res));
        router.post('/api/widget/track/:uuid', express.json(), (req, res) => controller.trackMedia(req, res));
    }

    getManifest() {
        return {
            id: 'player-admin', name: 'Régie OBS', icon: '🎬', path: '/player-admin',
            description: 'Configurez vos sources médias (Twitch, YouTube) et générez les liens de vos widgets automatiques pour OBS Studio.',
            actionText: 'player.action_btn', requiredPermission: 'basic_features',
            category: 'Overlays OBS', categoryOrder: 25, order: 1
        };
    }
}
module.exports = PlayerPlugin;
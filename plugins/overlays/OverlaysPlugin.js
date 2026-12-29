const BasePlugin = require('../../core/plugins/BasePlugin');
const OverlaysController = require('./classes/OverlaysController');
const HtmlRenderer = require('../../core/utils/HtmlRenderer');
const express = require('express');
const path = require('path');

class OverlaysPlugin extends BasePlugin {
    registerRoutes(router, isAuthenticated, requirePermission) {
        const controller = new OverlaysController(this.context);

        router.use('/assets/overlays', express.static(path.join(__dirname, 'public')));

        // 🔒 Vues
        router.get('/overlays-admin', isAuthenticated, requirePermission('basic_features'), HtmlRenderer.generate(path.join(__dirname, 'public/overlays-admin.html')));
        // L'éditeur plein écran
        router.get('/overlay-editor/:id', isAuthenticated, requirePermission('basic_features'), HtmlRenderer.generate(path.join(__dirname, 'public/overlay-editor.html')));

        // 🔒 API REST
        router.get('/api/overlays', isAuthenticated, requirePermission('basic_features'), (req, res) => controller.getOverlays(req, res));
        router.post('/api/overlays', isAuthenticated, requirePermission('basic_features'), express.json(), (req, res) => controller.createOverlay(req, res));
        router.delete('/api/overlays/:id', isAuthenticated, requirePermission('basic_features'), (req, res) => controller.deleteOverlay(req, res));

        // API des Templates et de l'Éditeur
        router.get('/api/overlays/item/:id', isAuthenticated, requirePermission('basic_features'), (req, res) => controller.getOverlayById(req, res));
        router.get('/api/overlays/templates', isAuthenticated, requirePermission('basic_features'), (req, res) => controller.getTemplates(req, res));
        router.put('/api/overlays/:id/config', isAuthenticated, requirePermission('basic_features'), express.json(), (req, res) => controller.updateOverlayConfig(req, res));

        // 🌐 OBS Public API
        router.get('/widget/overlay/:uuid', (req, res) => controller.serveWidget(req, res));
    }

    getManifest() {
        return {
            id: 'overlays-admin', name: 'Écrans de diffusion', icon: '🖥️', path: '/overlays-admin',
            description: 'Gérez vos écrans (Début de stream, Pause, Fin) et intégrez-les facilement comme sources navigateur dans OBS.',
            actionText: 'overlays.action_btn', requiredPermission: 'basic_features',
            category: 'Overlays OBS', categoryOrder: 25, order: 2
        };
    }
}

module.exports = OverlaysPlugin;
const express = require('express');
const path = require('path');
const SecurityController = require('./classes/SecurityController');
const HtmlRenderer = require('../../core/utils/HtmlRenderer');

class SecurityModule {
    constructor(context) { this.context = context; }

    registerRoutes(router, isAuthenticated) {
        const controller = new SecurityController(this.context);
        router.use('/assets/security', express.static(path.join(__dirname, 'public')));

        router.get('/security', isAuthenticated, HtmlRenderer.generate(path.join(__dirname, 'public/security.html')));

        router.get('/api/profile/security', isAuthenticated, (req, res) => controller.getSecurityStatus(req, res));

        router.put('/api/profile/password', isAuthenticated, (req, res) => controller.updatePassword(req, res));

        router.post('/api/profile/2fa/generate', isAuthenticated, (req, res) => controller.generate2FA(req, res));
        router.post('/api/profile/2fa/enable', isAuthenticated, (req, res) => controller.enable2FA(req, res));
        router.delete('/api/profile/2fa', isAuthenticated, (req, res) => controller.disable2FA(req, res));

        router.get('/api/profile/widget-key', isAuthenticated, (req, res) => controller.getWidgetKey(req, res));
        router.post('/api/profile/widget-key/regenerate', isAuthenticated, (req, res) => controller.regenerateWidgetKey(req, res));
    }

    getManifest() {
        return { id: 'security', name: 'Sécurité & Accès', icon: '🔒', path: '/security', hideCard: true, category: 'Mon compte', actionText: 'security.action_btn', categoryOrder: 100, order: 2 };
    }
}
module.exports = SecurityModule;
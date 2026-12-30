const express = require('express');
const path = require('path');
const PlatformController = require('./classes/PlatformController');
const HtmlRenderer = require('../../core/utils/HtmlRenderer');

class PlatformsModule {
    constructor(context) { this.context = context; }

    registerRoutes(router, isAuthenticated, requirePermission) {
        const controller = new PlatformController(this.context);
        router.use('/assets/platforms', express.static(path.join(__dirname, 'public')));

        router.get('/platforms', isAuthenticated, HtmlRenderer.generate(path.join(__dirname, 'public/platforms.html')));

        router.get('/api/platforms/manifest', isAuthenticated, (req, res) => controller.getManifest(req, res));
        router.post('/api/onair/toggle', isAuthenticated, (req, res) => controller.toggleOnAir(req, res));
        router.post('/api/platforms/toggle', isAuthenticated, (req, res) => controller.togglePlatform(req, res));
        router.post('/api/platforms/youtube/quota-profile', isAuthenticated, (req, res) => controller.updateQuotaProfile(req, res));
        router.post('/api/platforms/youtube/rescan', isAuthenticated, (req, res) => controller.rescanYouTubeLive(req, res));
        router.get('/api/platforms/status/:platform', isAuthenticated, (req, res) => controller.getPlatformStatus(req, res));
        router.get('/api/platforms/auth-url/:platform', isAuthenticated, (req, res) => controller.getAuthUrl(req, res));
        router.delete('/api/platforms/:platform', isAuthenticated, (req, res) => controller.deletePlatform(req, res));
    }

    getManifest() {
        return {
            id: 'platforms', name: 'Comptes liés', icon: '🔑', path: '/platforms',
            description: 'Associez vos comptes Twitch et YouTube, mettez temporairement vos directs en pause (sans couper la Régie OBS) et pilotez votre budget de quota YouTube.',
            actionText: 'platforms.action_btn', category: 'Réglages', order: 2
        };
    }
}
module.exports = PlatformsModule;
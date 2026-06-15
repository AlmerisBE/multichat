const express = require('express');
const path = require('path');
const fs = require('fs');
const PlatformController = require('./classes/PlatformController');

class PlatformsModule {
    constructor(context) { this.context = context; }
    
    registerRoutes(router, isAuthenticated, requirePermission) {
        const controller = new PlatformController(this.context);
        router.use('/assets/platforms', express.static(path.join(__dirname, 'public')));
        
        router.get('/platforms', isAuthenticated, (req, res) => {
            let content = fs.readFileSync(path.join(__dirname, 'public/platforms.html'), 'utf8');
            content = content.replace(/\?v=APP_VERSION/g, `?v=${res.locals.appVersion || Date.now()}`);
            res.send(content);
        });

        // Vos routes API inchangées
        router.get('/api/platforms/manifest', isAuthenticated, (req, res) => controller.getManifest(req, res));
        router.post('/api/onair/toggle', isAuthenticated, (req, res) => controller.toggleOnAir(req, res));
        router.post('/api/platforms/toggle', isAuthenticated, (req, res) => controller.togglePlatform(req, res));
        router.get('/api/platforms/status/:platform', isAuthenticated, (req, res) => controller.getPlatformStatus(req, res));
        router.get('/api/platforms/auth-url/:platform', isAuthenticated, (req, res) => controller.getAuthUrl(req, res));
        router.delete('/api/platforms/:platform', isAuthenticated, (req, res) => controller.deletePlatform(req, res));
    }

    getManifest() {
        return {
            id: 'platforms', name: 'Comptes liés', icon: '🔑', path: '/platforms',
            description: 'Associez ou déconnectez vos comptes de streaming Twitch et YouTube et activez la conformité RGPD de collecte.',
            actionText: 'Gérer les clés', category: 'Réglages', order: 2
        };
    }
}
module.exports = PlatformsModule;
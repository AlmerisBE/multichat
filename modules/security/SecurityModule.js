const express = require('express');
const path = require('path');
const fs = require('fs');
const SecurityController = require('./classes/SecurityController');

class SecurityModule {
    constructor(context) { this.context = context; }

    registerRoutes(router, isAuthenticated) {
        const controller = new SecurityController(this.context);
        router.use('/assets/security', express.static(path.join(__dirname, 'public')));

        router.get('/security', isAuthenticated, (req, res) => {
            let content = fs.readFileSync(path.join(__dirname, 'public/security.html'), 'utf8');
            content = content.replace(/\?v=APP_VERSION/g, `?v=${res.locals.appVersion || Date.now()}`);
            res.send(content);
        });

        router.get('/api/profile/security', isAuthenticated, (req, res) => controller.getSecurityStatus(req, res));
        router.put('/api/profile/password', isAuthenticated, (req, res) => controller.updatePassword(req, res));
        router.post('/api/profile/2fa/generate', isAuthenticated, (req, res) => controller.generate2FA(req, res));
        router.post('/api/profile/2fa/enable', isAuthenticated, (req, res) => controller.enable2FA(req, res));
        router.delete('/api/profile/2fa', isAuthenticated, (req, res) => controller.disable2FA(req, res));
    }

    getManifest() {
        return { id: 'security', name: 'Sécurité & Accès', icon: '🔒', path: '/security', hideCard: true, category: 'Mon compte', order: 2 };
    }
}
module.exports = SecurityModule;
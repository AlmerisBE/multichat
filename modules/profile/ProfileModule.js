const express = require('express');
const path = require('path');
const fs = require('fs');
const ProfileController = require('./classes/ProfileController');

class ProfileModule {
    constructor(context) { this.context = context; }

    registerRoutes(router, isAuthenticated) {
        const controller = new ProfileController(this.context);
        router.use('/assets/profile', express.static(path.join(__dirname, 'public')));

        router.get('/profile', isAuthenticated, (req, res) => {
            let content = fs.readFileSync(path.join(__dirname, 'public/profile.html'), 'utf8');
            content = content.replace(/\?v=APP_VERSION/g, `?v=${res.locals.appVersion || Date.now()}`);
            res.send(content);
        });

        router.get('/api/profile', isAuthenticated, (req, res) => controller.getProfile(req, res));
        router.put('/api/profile', isAuthenticated, (req, res) => controller.updateProfile(req, res));
    }

    getManifest() {
        return { id: 'profile-info', name: 'Mes coordonnées', icon: '👤', path: '/profile', hideCard: true, category: 'Mon compte', order: 1 };
    }
}
module.exports = ProfileModule;
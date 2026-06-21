const express = require('express');
const path = require('path');
const ProfileController = require('./classes/ProfileController');
const HtmlRenderer = require('../../core/utils/HtmlRenderer');

class ProfileModule {
    constructor(context) { this.context = context; }

    registerRoutes(router, isAuthenticated) {
        const controller = new ProfileController(this.context);
        router.use('/assets/profile', express.static(path.join(__dirname, 'public')));

        router.get('/profile', isAuthenticated, HtmlRenderer.generate(path.join(__dirname, 'public/profile.html')));

        router.get('/api/profile', isAuthenticated, (req, res) => controller.getProfile(req, res));
        router.put('/api/profile', isAuthenticated, (req, res) => controller.updateProfile(req, res));
    }

    getManifest() {
        return { id: 'profile-info', name: 'Mes coordonnées', icon: '👤', path: '/profile', hideCard: true, category: 'Mon compte', actionText: 'profile.action_btn', categoryOrder: 100, order: 1 };
    }
}
module.exports = ProfileModule;
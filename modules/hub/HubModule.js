const express = require('express');
const path = require('path');
const HubController = require('./classes/HubController');

class HubModule {
    constructor(context) {
        this.context = context;
    }

    registerRoutes(router, isAuthenticated) {
        const controller = new HubController(this.context);

        router.use('/assets/hub', express.static(path.join(__dirname, 'public')));
        router.get('/home', isAuthenticated, (req, res) => controller.renderHomePage(req, res));
    }

    getManifest() {
        return {
            id: 'home',
            name: 'Accueil',
            icon: '🏠',
            path: '/home',
            hideCard: true,
            category: 'root',
            order: 1
        };
    }
}

module.exports = HubModule;
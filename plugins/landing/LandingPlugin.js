const BasePlugin = require('../../core/plugins/BasePlugin');
const LandingController = require('./classes/LandingController');
const express = require('express');
const path = require('path');

class LandingPlugin extends BasePlugin {
    registerRoutes(router, isAuthenticated, requirePermission) {
        const controller = new LandingController(this.context);

        router.use('/assets/landing', express.static(path.join(__dirname, 'public')));

        // ⚡ Prise de contrôle de la route racine déléguée au contrôleur
        router.get('/',
            (req, res, next) => controller.redirectIfAuth(req, res, next),
            (req, res) => controller.renderLandingPage(req, res)
        );
    }
}

module.exports = LandingPlugin;
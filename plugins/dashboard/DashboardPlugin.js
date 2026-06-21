const BasePlugin = require('../../core/plugins/BasePlugin');
const DashboardController = require('./classes/DashboardController');
const express = require('express');
const path = require('path');
const HtmlRenderer = require('../../core/utils/HtmlRenderer');

class DashboardPlugin extends BasePlugin {
    registerRoutes(router, isAuthenticated, requirePermission) {
        const controller = new DashboardController(this.context);
        router.use('/assets/dashboard', express.static(path.join(__dirname, 'public')));
        router.get('/dashboard', isAuthenticated, requirePermission('basic_features'), (req, res) => controller.renderDashboardPage(req, res));
    }

    getManifest() {
        return {
            id: 'dashboard', name: 'Régie Complète', icon: '🎛️', path: '/dashboard',
            description: 'Vue globale de production : Chat, Activité, Spectateurs et Performances en temps réel.',
            actionText: 'dashboard.action_btn', requiredPermission: 'basic_features',
            category: 'Outils en direct', categoryOrder: 1, order: 0
        };
    }
}

module.exports = DashboardPlugin;
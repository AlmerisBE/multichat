const express = require('express');
const path = require('path');
const SessionsController = require('./classes/SessionsController');
const HtmlRenderer = require('../../core/utils/HtmlRenderer');

class SessionsModule {
    constructor(context) { this.context = context; }

    registerRoutes(router, isAuthenticated, requirePermission) {
        const controller = new SessionsController(this.context);
        router.use('/assets/sessions', express.static(path.join(__dirname, 'public')));

        router.get('/sessions-manager', isAuthenticated, requirePermission('view_analytics'), HtmlRenderer.generate(path.join(__dirname, 'public/sessions-manager.html')));

        router.delete('/api/analytics/sessions/:id', isAuthenticated, requirePermission('view_analytics'), (req, res) => controller.deleteSession(req, res));

    }

    getManifest() {
        return {
            id: 'sessions_manager', name: 'Gestion des Sessions', icon: '🗑️', path: '/sessions-manager',
            description: 'Gérez l\'historique de vos sessions de stream et purgez les données erronées ou les tests inutiles.',
            actionText: 'analytics.action_manage_data', requiredPermission: 'view_analytics',
            category: 'Réglages', order: 3
        };
    }
}
module.exports = SessionsModule;
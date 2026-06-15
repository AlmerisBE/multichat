const express = require('express');
const path = require('path');
const fs = require('fs');
const SessionsController = require('./classes/SessionsController');

class SessionsModule {
    constructor(context) { this.context = context; }

    registerRoutes(router, isAuthenticated, requirePermission) {
        const controller = new SessionsController(this.context);
        router.use('/assets/sessions', express.static(path.join(__dirname, 'public')));

        router.get('/sessions-manager', isAuthenticated, requirePermission('view_analytics'), (req, res) => {
            let content = fs.readFileSync(path.join(__dirname, 'public/sessions-manager.html'), 'utf8');
            content = content.replace(/\?v=APP_VERSION/g, `?v=${res.locals.appVersion || Date.now()}`);
            res.send(content);
        });

        // API de gestion (On la retire du plugin Analytics pour la mettre ici)
        router.delete('/api/analytics/sessions/:id', isAuthenticated, requirePermission('view_analytics'), (req, res) => controller.deleteSession(req, res));
        
        // Note: La vue utilise aussi /api/analytics/global, qui peut rester dans AnalyticsPlugin car c'est de la lecture de stats.
    }

    getManifest() {
        return {
            id: 'sessions_manager', name: 'Gestion des Sessions', icon: '🗑️', path: '/sessions-manager',
            description: 'Gérez l\'historique de vos sessions de stream et purgez les données erronées ou les tests inutiles.',
            actionText: 'Gérer les données', requiredPermission: 'view_analytics',
            category: 'Réglages', order: 3
        };
    }
}
module.exports = SessionsModule;
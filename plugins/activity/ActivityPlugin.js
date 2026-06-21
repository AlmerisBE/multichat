const BasePlugin = require('../../core/plugins/BasePlugin');
const ActivityController = require('./classes/ActivityController');
const ActivityDispatcher = require('./classes/ActivityDispatcher');
const ActivityRepository = require('./classes/ActivityRepository');
const express = require('express');
const path = require('path');

class ActivityPlugin extends BasePlugin {
    constructor(context) {
        super(context);
        this.dispatcher = new ActivityDispatcher(this.context);
        // ⚡ Instanciation
        this.activityRepo = new ActivityRepository(this.context.db);

        this.context.eventBus.on('streamEvent', async ({ userId, event }) => {
            await this.dispatcher.handleEvent(userId, event);
        });
    }

    registerRoutes(router, isAuthenticated, requirePermission) {
        const controller = new ActivityController(this.context);
        router.use('/assets/activity', express.static(path.join(__dirname, 'public')));
        router.get('/activity', isAuthenticated, requirePermission('basic_features'), (req, res) => controller.renderActivityPage(req, res));
    }

    registerSocket(socket, userId) {
        // ⚡ Appel au Repository
        this.activityRepo.getRecentEvents(userId, 50).then(history => socket.emit('activity-history', history));
    }

    getDispatchers() {
        return {
            event: async (userId, event) => await this.dispatcher.handleEvent(userId, event)
        };
    }

    getManifest() {
        return {
            id: 'activity', name: "Flux d'Activité", icon: '🔔', path: '/activity',
            description: "Suivez l'historique persistant des abonnements, dons, Cheers et récompenses de points de chaîne de vos streams.",
            actionText: 'activity.action_btn', requiredPermission: 'basic_features',
            category: 'Outils en direct', categoryOrder: 1, order: 3
        };
    }
}
module.exports = ActivityPlugin;
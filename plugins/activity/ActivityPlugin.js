const BasePlugin = require('../../core/plugins/BasePlugin');
const ActivityController = require('./classes/ActivityController');
const express = require('express');
const path = require('path');

class ActivityPlugin extends BasePlugin {
    constructor(context) {
        super(context);
        this.context.eventBus.on('streamEvent', async ({ userId, event }) => {
            await this.context.db.logStreamEvent(userId, event);
            this.context.sockets.broadcastEvent(userId, event);

            if (event.type === 'live_online') this.context.onAirManager.toggleState(userId, true);
            else if (event.type === 'live_offline') this.context.onAirManager.toggleState(userId, false);
        });
    }
    
    registerRoutes(router, isAuthenticated, requirePermission) {
        const controller = new ActivityController(this.context);
        
        router.use('/assets/activity', express.static(path.join(__dirname, 'public')));
        router.get('/activity', isAuthenticated, requirePermission('basic_features'), (req, res) => controller.renderActivityPage(req, res));
    }

    registerSocket(socket, userId) {
        this.context.db.getRecentEvents(userId, 50).then(history => socket.emit('activity-history', history));
    }

    getDispatchers() {
        return {
            event: async (userId, event) => {
                await this.context.db.logStreamEvent(userId, event);
                this.context.sockets.broadcastEvent(userId, event);

                if (event.type === 'live_online') this.context.onAirManager.toggleState(userId, true);
                else if (event.type === 'live_offline') this.context.onAirManager.toggleState(userId, false);
            }
        };
    }

    getManifest() {
        return {
            id: 'activity', name: "Flux d'Activité", icon: '🔔', path: '/activity',
            description: "Suivez l'historique persistant des abonnements, dons, Cheers et récompenses de points de chaîne de vos streams.",
            actionText: 'Ouvrir le flux', requiredPermission: 'basic_features',
            category: 'Outils en direct', order: 3
        };
    }
}
module.exports = ActivityPlugin;
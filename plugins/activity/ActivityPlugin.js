const BasePlugin = require('../../core/plugins/BasePlugin');
const express = require('express');
const path = require('path');
const requirePermission = require('../../core/auth/rbac'); // ⚡ NOUVEAU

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
    
    registerRoutes(router, isAuthenticated) {
        router.use('/assets/activity', express.static(path.join(__dirname, 'public')));
        // Protection de la route par la permission 'basic_features'
        router.get('/activity', isAuthenticated, requirePermission('basic_features'), (req, res) => res.sendFile(path.join(__dirname, 'public/activity.html')));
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
            id: 'activity',
            name: "Flux d'Activité",
            icon: '🔔',
            path: '/activity',
            description: "Suivez l'historique persistant des abonnements, dons, Cheers et récompenses de points de chaîne de vos streams.",
            actionText: 'Ouvrir le flux',
            requiredPermission: 'basic_features' // Masquage Front-end
        };
    }
}
module.exports = ActivityPlugin;
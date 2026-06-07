const FeatureModule = require('../core/FeatureModule');
const path = require('path');

class ActivityFeature extends FeatureModule {
    registerRoutes(router, isAuthenticated) {
        router.get('/activity', isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/activity.html')));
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
}
module.exports = ActivityFeature;
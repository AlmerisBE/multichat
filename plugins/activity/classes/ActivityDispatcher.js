const ActivityRepository = require('./ActivityRepository');

class ActivityDispatcher {
    constructor(context) {
        this.context = context;
        // ⚡ Instanciation
        this.activityRepo = new ActivityRepository(context.db);
    }

    async handleEvent(userId, event) {
        // ⚡ Appel au Repository
        await this.activityRepo.logStreamEvent(userId, event);
        this.context.sockets.broadcastEvent(userId, event);

        // Pilotage de la régie
        if (event.type === 'live_online') {
            this.context.onAirManager.toggleState(userId, true);
        } else if (event.type === 'live_offline') {
            this.context.onAirManager.toggleState(userId, false);
        }
    }
}

module.exports = ActivityDispatcher;
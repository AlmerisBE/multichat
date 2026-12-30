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

        // Pilotage multi-sources de la régie (évite qu'un arrêt Twitch ne coupe un live YouTube encore actif)
        if (event.type === 'live_online') {
            if (typeof this.context.onAirManager.setPlatformLiveState === 'function') {
                this.context.onAirManager.setPlatformLiveState(userId, event.platform || 'stream', true);
            } else {
                this.context.onAirManager.toggleState(userId, true);
            }
        } else if (event.type === 'live_offline') {
            if (typeof this.context.onAirManager.setPlatformLiveState === 'function') {
                this.context.onAirManager.setPlatformLiveState(userId, event.platform || 'stream', false);
            } else {
                this.context.onAirManager.toggleState(userId, false);
            }
        }
    }
}

module.exports = ActivityDispatcher;
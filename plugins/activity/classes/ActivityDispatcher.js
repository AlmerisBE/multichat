class ActivityDispatcher {
    constructor(context) {
        this.context = context;
    }

    /**
     * Traite un événement de flux (sub, cheer, etc.) ou de statut de diffusion
     */
    async handleEvent(userId, event) {
        await this.context.db.logStreamEvent(userId, event);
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
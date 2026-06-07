class OnAirManager {
    constructor(userManager, sockets, eventBus) {
        this.userManager = userManager;
        this.sockets = sockets;
        this.eventBus = eventBus;

        // ⚡ Le OnAirManager écoute les demandes de rollback des plateformes
        this.eventBus.on('rollbackOnAir', ({ userId }) => this.toggleState(userId, false));
    }

    getState(userId) { return this.userManager.getOnAirState(userId); }

    toggleState(userId, online) {
        this.userManager.setOnAirState(userId, online);
        this.sockets.broadcastOnAirState(userId, online);
        
        // ⚡ On crie le changement d'état sur le Bus Global !
        this.eventBus.emit('onAirStatusChanged', { userId, online });
        return true;
    }
}
module.exports = OnAirManager;
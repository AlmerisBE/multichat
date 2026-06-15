const OnAirDispatcher = require('./classes/OnAirDispatcher');

class OnAirManager {
    constructor(userManager, sockets, eventBus) {
        this.userManager = userManager;
        this.sockets = sockets;
        this.eventBus = eventBus;

        // Délégation de l'écoute asynchrone au Dispatcher
        this.dispatcher = new OnAirDispatcher(this, this.eventBus);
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
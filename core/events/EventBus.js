const EventEmitter = require('events');

class EventBus extends EventEmitter {
    constructor() {
        super();
        // On augmente la limite de base (10) car un utilisateur avec 3 plateformes actives
        // va générer de multiples écouteurs légitimes en parallèle.
        this.setMaxListeners(100); 
    }
}

module.exports = EventBus;
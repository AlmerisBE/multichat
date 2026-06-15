class OnAirDispatcher {
    constructor(manager, eventBus) {
        this.manager = manager;
        this.eventBus = eventBus;
        
        // ⚡ Le dispatcher écoute les demandes de rollback des plateformes
        this.eventBus.on('rollbackOnAir', ({ userId }) => {
            this.manager.toggleState(userId, false);
        });
    }
}

module.exports = OnAirDispatcher;
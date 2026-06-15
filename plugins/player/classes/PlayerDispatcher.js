class PlayerDispatcher {
    constructor(context) {
        this.context = context;
    }

    /**
     * Propage l'information qu'un média a été lu avec succès par le widget OBS
     */
    dispatchMediaPlayed(userId, platform) {
        this.context.eventBus.emit('mediaPlayed', { userId, platform });
    }
}

module.exports = PlayerDispatcher;
class OnAirManager {
    /**
     * @param {Object} platformManager - Instance pour démarrer/arrêter les flux matériels
     * @param {Object} userManager - Instance pour stocker l'état
     * @param {Object} sockets - Instance pour notifier l'interface client
     */
    constructor(platformManager, userManager, sockets) {
        this.platformManager = platformManager;
        this.userManager = userManager;
        this.sockets = sockets;
    }

    /**
     * Récupère l'état actuel pour un utilisateur
     */
    getState(userId) {
        return this.userManager.getOnAirState(userId);
    }

    /**
     * Bascule l'état de diffusion et orchestre les différents modules
     */
    toggleState(userId, online) {
        // 1. On demande aux plateformes matérielles de s'allumer ou de s'éteindre
        const success = this.platformManager.toggleLiveStates(userId, online);
        
        // 2. Si l'allumage échoue (ex: erreur de token), on force l'extinction
        if (online && !success) {
            this.userManager.setOnAirState(userId, false);
            this.sockets.broadcastOnAirState(userId, false);
            return false;
        }

        // 3. Si tout s'est bien passé, on valide l'état et on notifie les overlays/interfaces
        this.userManager.setOnAirState(userId, online);
        this.sockets.broadcastOnAirState(userId, online);
        return true;
    }
}

module.exports = OnAirManager;
/**
 * Interface abstraite pour tous les modules de fonctionnalités (Plugins).
 */
class FeatureModule {
    /**
     * @param {Object} context - { db, sockets, onAirManager, config }
     */
    constructor(context) {
        this.context = context;
    }

    // A brancher sur Express
    registerRoutes(router, isAuthenticated) {}
    
    // A brancher à la connexion d'un nouvel onglet
    registerSocket(socket, userId) {}
    
    // A brancher sur les événements des plateformes (Twitch/YouTube)
    getDispatchers() { 
        return { message: null, event: null, members: null }; 
    }

    // Gestion du cycle de vie mémoire
    onUserActive(userId) {}
    onUserInactive(userId) {}
}

module.exports = FeatureModule;
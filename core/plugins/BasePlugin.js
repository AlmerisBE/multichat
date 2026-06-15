/**
 * Interface abstraite pour tous les modules de fonctionnalités (Plugins).
 */
class BasePlugin {
    /**
     * @param {Object} context - { db, sockets, onAirManager, config }
     */
    constructor(context) {
        this.context = context;
    }

    // A brancher sur Express
    registerRoutes(router, isAuthenticated, requirePermission) {}
    
    // A brancher à la connexion d'un nouvel onglet
    registerSocket(socket, userId) {}
    
    // A brancher sur les événements des plateformes (Twitch/YouTube)
    getDispatchers() { 
        return { message: null, event: null, members: null }; 
    }

    // Gestion du cycle de vie mémoire
    onUserActive(userId) {}
    onUserInactive(userId) {}

    /**
     * ⚡ AGNOSTIQUE : Expose l'identité visuelle et le routage du plugin pour l'interface
     * @returns {Object|null}
     */
    getManifest() {
        return null; // Par défaut, un plugin fonctionne en arrière-plan (ex: Analytics)
    }
}

module.exports = BasePlugin;
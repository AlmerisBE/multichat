const EventEmitter = require('events');

class EventBus {
    constructor() {
        // Bus principal pour les managers systèmes (OnAirManager, etc.)
        this.globalBus = new EventEmitter();
        this.globalBus.setMaxListeners(50);
        
        // Map contenant un mini-bus d'événements exclusif pour chaque utilisateur actif
        this.userBuses = new Map();
    }

    /**
     * Récupère ou instancie un bus isolé pour un locataire précis
     * @private
     */
    _getUserBus(userId) {
        if (!this.userBuses.has(userId)) {
            const bus = new EventEmitter();
            // 20 écouteurs max par utilisateur (largement suffisant pour ses plugins et plateformes)
            bus.setMaxListeners(20); 
            this.userBuses.set(userId, bus);
        }
        return this.userBuses.get(userId);
    }

    /**
     * ⚡ Émission intelligente : Route vers l'utilisateur concerné ET vers le système global
     */
    emit(eventName, payload) {
        const userId = payload?.userId;
        
        // 1. Routage strict et isolé vers le locataire (si spécifié)
        if (userId) {
            this._getUserBus(userId).emit(eventName, payload);
        }
        
        // 2. Propagation système (pour les composants centraux qui ont besoin de tout voir)
        this.globalBus.emit(eventName, payload);
    }

    /**
     * ⚡ Souscription : S'abonne au canal d'un utilisateur précis ou au canal global
     */
    on(eventName, listener, userId = null) {
        if (userId) {
            this._getUserBus(userId).on(eventName, listener);
        } else {
            this.globalBus.on(eventName, listener);
        }
    }

    /**
     * ⚡ Retrait d'un écouteur
     */
    off(eventName, listener, userId = null) {
        if (userId && this.userBuses.has(userId)) {
            this._getUserBus(userId).off(eventName, listener);
        } else if (!userId) {
            this.globalBus.off(eventName, listener);
        }
    }

    /**
     * 🧹 Garbage Collector : Purge définitivement le canal en mémoire d'un utilisateur
     */
    clearUser(userId) {
        if (this.userBuses.has(userId)) {
            this.userBuses.get(userId).removeAllListeners();
            this.userBuses.delete(userId);
        }
    }
}

module.exports = EventBus;
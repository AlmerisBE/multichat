const EventEmitter = require('events');

class BasePlatform extends EventEmitter {
    constructor(name, config) {
        super();
        this.name = name;
        this.config = config;
        this.isOnAir = false;
    }

    /**
     * @abstract Initialise les connexions de base, charge les tokens
     */
    async init() {
        throw new Error(`[${this.name.toUpperCase()}] La méthode init() doit être implémentée.`);
    }

    /**
     * @abstract Démarre l'écoute passive ou active (IRC, Polling...) de la plateforme
     */
    connect() {
        throw new Error(`[${this.name.toUpperCase()}] La méthode connect() doit être implémentée par la classe enfant.`);
    }

    /**
     * Déclenche le réveil spécifique à la plateforme
     */
    onAirWakeUp() {
        if (this.isOnAir) return true;
        console.log(`[${this.name.toUpperCase()}] Signal On Air reçu. Réveil des services...`);
        this.isOnAir = true;
        return this._startLiveServices();
    }

/**
     * Déclenche la mise en sommeil et force l'arrêt des boucles enfants
     */
    onAirSleep() {
        // Même si la classe de base pense être déjà hors ligne,
        // on exécute systématiquement l'extinction interne pour tuer les timeouts résiduels.
        console.log(`[${this.name.toUpperCase()}] Signal Off Air / Veille traité.`);
        this.isOnAir = false;
        this._stopLiveServices();
    }

    // Méthodes internes optionnelles à surcharger par les enfants
    _startLiveServices() { return true; }
    _stopLiveServices() {}

    // Centralisation des émissions d'événements vers le orchestrateur
    emitMessage(author, text, color = null) {
        this.emit('message', { platform: this.name, author, text, color, timestamp: Date.now() });
    }

    emitMemberList(members) {
        this.emit('members', { platform: this.name, members });
    }

    emitEvent(type, username, detail_text = null) {
        this.emit('event', { platform: this.name, type, username, detail_text, timestamp: Date.now() });
    }

    emitRollback() {
        this.emit('rollback');
    }
}

module.exports = BasePlatform;
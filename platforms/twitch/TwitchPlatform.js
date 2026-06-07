const BasePlatform = require('../../core/platforms/BasePlatform');
const TwitchOAuthManager = require('./TwitchOAuthManager');
const TwitchEventManager = require('./TwitchEventManager');
const Logger = require('../../core/utils/Logger');

class TwitchPlatform extends BasePlatform {
    constructor(config, context, userId = null) {
        super('twitch', config, context, userId);
        
        // 🧱 COMPOSITION ORIENTÉE OBJET : Instanciation des deux sous-gérants spécialisés
        this.oauthManager = new TwitchOAuthManager(config);
        this.eventManager = new TwitchEventManager(config, this.oauthManager, (type, payload) => this._handleSubManagerEvents(type, payload));
        
        // On expose le routeur de l'infra OAuth à PlatformManager/Express de façon transparente
        this.router = this.oauthManager.router;
    }

    /**
     * Délégation de l'initialisation BDD au manager OAuth dédié
     */
    async init() {
        return await this.oauthManager.init();
    }

    /**
     * Pont de transmission de l'identifiant utilisateur vers la couche OAuth parente
     */
    async loadUserCredentials(userId) {
        return await this.oauthManager.loadUserCredentials(userId);
    }

/**
     * Lancement de la machine IRC + EventSub
     * @param {number} [userId=1] - Id de secours si appelé au boot global
     */
    connect(userId = 1) {
        this.eventManager.start(userId);
    }

    /**
     * 🧼 DESTRUCTEUR NETTOYAGE : Invoqué uniquement lors d'un arrêt total ou reset forcé
     */
    disconnect() {
        Logger.info("[TWITCH] Arrêt forcé des liaisons IRC et EventSub.");
        this.eventManager.stop();
    }

    // ✂️ Ligne supprimée : _stopLiveServices() {} (Twitch ne s'endort jamais en OnAirSleep)

    /**
     * 🔌 INTERCEPTION INTERNE : Invoqué par la classe mère lors d'un onAirSleep()
     * Déconnecte proprement le WebSocket EventSub pour éviter les doublons au réveil
     * @protected
     */
    _stopLiveServices() {
        Logger.info("[TWITCH] Nettoyage des services EventSub en période de veille.");
        this.eventManager.stop();
    }

    /**
     * Envoi d'un message vers le chat externe
     */
    sendMessage(text) {
        this.eventManager.sendChatMessage(text);
    }

    /**
     * Extinction globale du module Twitch
     */
    disconnect() {
        this.eventManager.stop();
    }

    /**
     * 🛰️ AIGUILLAGE CENTRAL : Réceptionne les actions des sous-managers et les traduit en événements de BasePlatform
     * @private
     */
    _handleSubManagerEvents(type, payload) {
        switch (type) {
            case 'message':
                this.emitMessage(payload.author, payload.text, payload.color);
                break;
            case 'members':
                this.emitMemberList(payload);
                break;
            case 'event':
                this.emitEvent(payload.type, payload.username, payload.detail_text);
                break;
            case 'rollback':
                this.emitRollback();
                break;
        }
    }

    /**
     * Surcharge de la méthode parente de callback pour y injecter l'userId
     */
    async handleCallback(code, userId) {
        return await this.oauthManager.handleCallback(code, userId);
    }
}

module.exports = TwitchPlatform;
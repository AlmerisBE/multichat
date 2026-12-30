const EventEmitter = require('events');
const Logger = require('../utils/Logger');

class BasePlatform extends EventEmitter {
    constructor(name, config, context, userId = null) {
        super();
        this.name = name;
        this.config = config;
        this.context = context;
        this.userId = userId;
        this.isOnAir = false;
        this._liveEnabled = true;

        // ⚡ Abonnements aux annonces (Uniquement pour les instances liées à un utilisateur)
        if (this.userId && this.context && this.context.eventBus) {
            this._onAirListener = (payload) => {
                // L'EventBus garantit que ce message nous est destiné.
                if (payload.online && this.config.dependsOnAir) this.onAirWakeUp();
                else if (!payload.online && this.config.dependsOnAir) this.onAirSleep();
            };
            
            // On s'abonne uniquement au mini-bus de l'utilisateur
            this.context.eventBus.on('onAirStatusChanged', this._onAirListener, this.userId);
        }

        // Auto-montage d'un dossier statique si la plateforme possède des assets
        this.router = require('express').Router();
        const fs = require('fs');
        const path = require('path');
        
        // On vérifie si un dossier 'public' existe dans le dossier de la plateforme
        const publicPath = path.join(__dirname, '../../platforms', this.name, 'public');
        if (fs.existsSync(publicPath)) {
            // S'il existe, on l'expose sous le chemin /assets/{platformName}/
            this.router.use(`/assets/${this.name}`, require('express').static(publicPath));
        }
    }

    async init() { throw new Error(`[${this.name}] init() non implémentée.`); }
    connect() { throw new Error(`[${this.name}] connect() non implémentée.`); }

    onAirWakeUp() {
        if (this._liveEnabled === false) {
            Logger.info(`[${this.name.toUpperCase()}] Directs en pause : maintien en veille (Régie OBS conservée).`);
            return false;
        }
        if (this.isOnAir) return true;
        Logger.info(`[${this.name.toUpperCase()}] Signal On Air perçu. Réveil de la plateforme...`);
        this.isOnAir = true;
        return this._startLiveServices();
    }

    onAirSleep() {
        Logger.info(`[${this.name.toUpperCase()}] Signal Off Air / Veille perçu.`);
        this.isOnAir = false;
        this._stopLiveServices();
    }

    /**
     * Coupe uniquement les services de direct temps réel tout en préservant les caches et accès médias passifs (Régie OBS)
     */
    disconnectLive() {
        this.isOnAir = false;
        this._stopLiveServices();
    }

    _startLiveServices() { return true; }
    _stopLiveServices() {}

    // ⚡ Redirection des émissions vers le Bus Global (avec préservation des métadonnées Highlights)
    emitMessage(author, text, color = null, extra = null) {
        if (!this.userId) return;
        const msg = { platform: this.name, author, text, color, timestamp: Date.now() };
        if (extra && extra.isHighlight) {
            msg.isHighlight = true;
        }
        if (extra && extra.meta) {
            msg.meta = extra.meta;
        }
        if (extra && extra.id) {
            msg.id = extra.id;
        }
        this.context.eventBus.emit('chatMessage', { userId: this.userId, msg });
    }

    emitMemberList(members) {
        if (!this.userId) return;
        this.context.eventBus.emit('memberListUpdate', { userId: this.userId, payload: { platform: this.name, members } });
    }

    emitEvent(type, username, detail_text = null, extra = null) {
        if (!this.userId) return;
        const eventPayload = { platform: this.name, type, username, detail_text, timestamp: Date.now() };
        if (extra && extra.isGiftRecipient) {
            eventPayload.isGiftRecipient = true;
        }
        this.context.eventBus.emit('streamEvent', { userId: this.userId, event: eventPayload });
    }

    emitRollback() {
        if (!this.userId) return;
        this.context.eventBus.emit('rollbackOnAir', { userId: this.userId });
    }

    // Signature abstraite pour l'envoi de message
    async sendMessage(text) { return false; }

    async getMetrics() { return null; }

    // Extraction agnostique de médias
    async getMedia(playerConfig) { return []; }

    /**
     * ⚡ AGNOSTIQUE : Renvoie l'identité visuelle de la plateforme pour générer l'interface
     */
    getManifest() {
        return {
            id: this.name,
            displayName: this.name.charAt(0).toUpperCase() + this.name.slice(1),
            icon: 'bi-box',
            color: '#ffffff'
        };
    }

    /**
     * 🧹 GARBAGE COLLECTOR : Détruit les écouteurs pour éviter les fuites de mémoire
     */
    destroy() {
        if (this.userId && this.context.eventBus) {
            // On se désabonne proprement du mini-bus
            this.context.eventBus.off('onAirStatusChanged', this._onAirListener, this.userId);
        }
        this.disconnect(); // Méthode enfant
        this.removeAllListeners();
    }
}

module.exports = BasePlatform;
const OnAirDispatcher = require('./classes/OnAirDispatcher');

class OnAirManager {
    constructor(userManager, sockets, eventBus) {
        this.userManager = userManager;
        this.sockets = sockets;
        this.eventBus = eventBus;
        this.activeSources = new Map();
        this.manualUsers = new Set();

        // Délégation de l'écoute asynchrone au Dispatcher
        this.dispatcher = new OnAirDispatcher(this, this.eventBus);
    }

    getState(userId) { return this.userManager.getOnAirState(userId); }

    getActiveSources(userId) {
        const set = this.activeSources.get(userId);
        return set ? Array.from(set) : [];
    }

    toggleState(userId, online) {
        if (!online) {
            this.activeSources.delete(userId);
            this.manualUsers.delete(userId);
        }
        this.userManager.setOnAirState(userId, online);
        this.sockets.broadcastOnAirState(userId, online);
        
        // ⚡ On crie le changement d'état sur le Bus Global !
        this.eventBus.emit('onAirStatusChanged', { userId, online });
        return true;
    }

    /**
     * Bascule manuelle déclenchée par le streamer (bouton EN LIGNE / VEILLE)
     */
    setManualState(userId, online) {
        if (online) {
            this.manualUsers.add(userId);
            this.toggleState(userId, true);
            this.eventBus.emit('manualOnAirWake', { userId });
            return true;
        }
        return this.toggleState(userId, false);
    }

    /**
     * Met à jour l'état live d'une source précise ('twitch', 'youtube', 'obs') sans couper
     * prématurément les autres plateformes encore en cours de diffusion.
     */
    setPlatformLiveState(userId, sourceName, isLive) {
        if (!userId || !sourceName) return false;
        const normalizedSource = String(sourceName).toLowerCase().trim();

        if (!this.activeSources.has(userId)) {
            this.activeSources.set(userId, new Set());
        }
        const sources = this.activeSources.get(userId);

        if (isLive) {
            sources.add(normalizedSource);
            // Dès qu'un flux réel (OBS, Twitch ou YouTube) prend le relais, la fin de tous les flux réels repassera en veille automatiquement
            this.manualUsers.delete(userId);
            if (!this.getState(userId)) {
                this.toggleState(userId, true);
                // toggleState(true) ne vide pas activeSources, mais on s'assure de la cohérence
                sources.add(normalizedSource);
            }
            return true;
        }

        sources.delete(normalizedSource);
        if (sources.size === 0) {
            this.activeSources.delete(userId);
            if (!this.manualUsers.has(userId) && this.getState(userId)) {
                this.toggleState(userId, false);
            }
        }
        return true;
    }
}
module.exports = OnAirManager;
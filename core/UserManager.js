class UserManager {
    constructor() {
        this.contexts = new Map();
    }

    /**
     * Crée ou récupère le contexte isolé d'un utilisateur
     */
    getContext(userId) {
        if (!this.contexts.has(userId)) {
            this.contexts.set(userId, {
                isOnAir: false,
                activeViewers: new Map() // Spectateurs isolés par streamer
            });
        }
        return this.contexts.get(userId);
    }

    getOnAirState(userId) {
        return this.getContext(userId).isOnAir;
    }

    setOnAirState(userId, state) {
        this.getContext(userId).isOnAir = state;
    }

    /**
     * Ajoute ou met à jour la date de dernière vue d'un ou plusieurs spectateurs
     */
    updateViewers(userId, platform, members) {
        const context = this.getContext(userId);
        const now = Date.now();
        
        members.forEach(m => {
            const key = `${platform}-${m.toLowerCase()}`;
            context.activeViewers.set(key, { name: m, platform, lastSeen: now });
        });
    }

    /**
     * Récupère la liste filtrée des spectateurs actifs (Vus il y a moins de 5 minutes)
     */
    getActiveViewers(userId) {
        const context = this.getContext(userId);
        const now = Date.now();
        const list = Array.from(context.activeViewers.values());
        
        return list.filter(v => (now - v.lastSeen) <= 5 * 60 * 1000);
    }

    /**
     * Supprime totalement les données en direct d'un utilisateur (Purge RAM)
     */
    clearContext(userId) {
        this.contexts.delete(userId);
    }
}

module.exports = UserManager;
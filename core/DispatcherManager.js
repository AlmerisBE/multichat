const db = require('./DatabaseManager');

class DispatcherManager {
    constructor(sockets, userManager, onAirManager) {
        this.sockets = sockets;
        this.userManager = userManager;
        this.onAirManager = onAirManager; // ⚡ Remplacement par l'instance officielle
    }

    getDispatchers() {
        return {
            message: (userId, msg) => this.handleMessage(userId, msg),
            event: async (userId, event) => this.handleEvent(userId, event),
            members: (userId, payload) => this.handleMembers(userId, payload)
        };
    }

    handleMessage(userId, msg) {
        this.sockets.broadcastMessage(userId, msg);
        
        if (msg.author && msg.platform) {
            this.userManager.updateViewers(userId, msg.platform, [msg.author]);
            const activeViewers = this.userManager.getActiveViewers(userId);
            this.sockets.broadcastMemberList(userId, { viewers: activeViewers, count: activeViewers.length });
        }
    }

    async handleEvent(userId, event) {
        await db.logStreamEvent(userId, event); 
        this.sockets.broadcastEvent(userId, event);

        // ⚡ Utilisation du gestionnaire de direct
        if (event.type === 'live_online') {
            console.log(`[Dispatcher] Activation automatique On Air pour l'utilisateur ${userId}.`);
            this.onAirManager.toggleState(userId, true);
        } else if (event.type === 'live_offline') {
            console.log(`[Dispatcher] Désactivation automatique On Air pour l'utilisateur ${userId}.`);
            this.onAirManager.toggleState(userId, false);
        }
    }

    handleMembers(userId, { platform, members }) {
        this.userManager.updateViewers(userId, platform, members);
        const activeViewers = this.userManager.getActiveViewers(userId);
        this.sockets.broadcastMemberList(userId, { viewers: activeViewers, count: activeViewers.length });
    }
}

module.exports = DispatcherManager;
class ViewersDispatcher {
    constructor(context, activeViewersDB) {
        this.context = context;
        this.activeViewersDB = activeViewersDB; // Partagé avec le Plugin pour la déconnexion
    }

    _getViewerMap(userId) {
        if (!this.activeViewersDB.has(userId)) this.activeViewersDB.set(userId, new Map());
        return this.activeViewersDB.get(userId);
    }

    /**
     * Traite un tableau brut de spectateurs
     */
    processMembers(userId, platform, members) {
        const viewerMap = this._getViewerMap(userId);
        const now = Date.now();
        const ACTIVE_WINDOW_MS = 5 * 60 * 1000;
        const STALE_PURGE_MS = 30 * 60 * 1000;

        members.forEach(m => viewerMap.set(`${platform}-${m.toLowerCase()}`, { name: m, platform, lastSeen: now }));

        const list = [];
        for (const [key, viewer] of viewerMap.entries()) {
            const age = now - viewer.lastSeen;
            if (age <= ACTIVE_WINDOW_MS) {
                list.push(viewer);
            } else if (age > STALE_PURGE_MS) {
                viewerMap.delete(key);
            }
        }

        this.context.sockets.broadcastMemberList(userId, { viewers: list, count: list.length });
    }

    handleMessage(userId, msg) {
        if (msg.author && msg.platform) {
            this.processMembers(userId, msg.platform, [msg.author]);
        }
    }
}

module.exports = ViewersDispatcher;
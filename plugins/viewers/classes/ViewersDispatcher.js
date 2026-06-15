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
        
        members.forEach(m => viewerMap.set(`${platform}-${m.toLowerCase()}`, { name: m, platform, lastSeen: now }));
        
        // Expiration au bout de 5 minutes
        const list = Array.from(viewerMap.values()).filter(v => (now - v.lastSeen) <= 5 * 60 * 1000);
        this.context.sockets.broadcastMemberList(userId, { viewers: list, count: list.length });
    }

    handleMessage(userId, msg) {
        if (msg.author && msg.platform) {
            this.processMembers(userId, msg.platform, [msg.author]);
        }
    }
}

module.exports = ViewersDispatcher;
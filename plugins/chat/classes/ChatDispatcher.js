class ChatDispatcher {
    constructor(context) {
        this.context = context;
        this.ignoredBotsMap = new Map();

        if (this.context?.eventBus && typeof this.context.eventBus.on === 'function') {
            this.context.eventBus.on('ignoredBotsUpdated', ({ userId, bots }) => {
                if (Array.isArray(bots)) {
                    this.ignoredBotsMap.set(userId, new Set(bots.map((b) => String(b).toLowerCase())));
                }
            });
        }
    }

    async ensureIgnoredBotsLoaded(userId) {
        if (this.ignoredBotsMap.has(userId)) return;
        if (!this.context?.db || typeof this.context.db.get !== 'function') return;
        try {
            const row = await this.context.db.get(`SELECT ignored_bots FROM users WHERE id = ?`, [userId]);
            const parsed = row?.ignored_bots ? JSON.parse(row.ignored_bots) : [];
            const list = Array.isArray(parsed) ? parsed : [];
            this.ignoredBotsMap.set(userId, new Set(list.map((b) => String(b).toLowerCase())));
        } catch (_) {
            this.ignoredBotsMap.set(userId, new Set());
        }
    }

    clearUser(userId) {
        this.ignoredBotsMap.delete(userId);
    }

    /**
     * Propage un message reçu d'une plateforme vers les WebSockets du front-end
     */
    handleMessage(userId, msg) {
        if (msg && !msg.isSelf && msg.author) {
            const botSet = this.ignoredBotsMap.get(userId);
            if (botSet && botSet.has(String(msg.author).toLowerCase())) {
                this.context.sockets.broadcastMessage(userId, { ...msg, isIgnoredBot: true });
                return;
            }
        }
        this.context.sockets.broadcastMessage(userId, msg);
    }
}

module.exports = ChatDispatcher;
const ACTIVE_WINDOW_MS = 5 * 60 * 1000;
const STALE_PURGE_MS = 30 * 60 * 1000;
const SWEEP_INTERVAL_MS = 60 * 1000;

class ViewersDispatcher {
    constructor(context, activeViewersDB) {
        this.context = context;
        this.activeViewersDB = activeViewersDB; // Partagé avec le Plugin pour la déconnexion
        this.ignoredBotsMap = new Map();
        this.lastActiveCounts = new Map();

        this.sweepTimer = setInterval(() => this.sweepAllUsers(), SWEEP_INTERVAL_MS);
        if (typeof this.sweepTimer?.unref === 'function') {
            this.sweepTimer.unref();
        }
    }

    stopSweep() {
        if (this.sweepTimer) {
            clearInterval(this.sweepTimer);
            this.sweepTimer = null;
        }
    }

    clearUser(userId) {
        this.ignoredBotsMap.delete(userId);
        this.lastActiveCounts.delete(userId);
    }

    setIgnoredBots(userId, bots) {
        const normalized = Array.isArray(bots)
            ? new Set(bots.map((b) => String(b).toLowerCase().trim()).filter(Boolean))
            : new Set();
        this.ignoredBotsMap.set(userId, normalized);

        // Si cet utilisateur a déjà des spectateurs en mémoire, on rafraîchit immédiatement sa vue OBS
        if (this.activeViewersDB.has(userId)) {
            const snapshot = this.getActiveSnapshot(userId);
            this.lastActiveCounts.set(userId, snapshot.count);
            this.context.sockets?.broadcastMemberList?.(userId, snapshot);
        }
    }

    async ensureIgnoredBotsLoaded(userId) {
        if (this.ignoredBotsMap.has(userId)) return;
        if (!this.context?.db || typeof this.context.db.get !== 'function') return;
        try {
            const row = await this.context.db.get(`SELECT ignored_bots FROM users WHERE id = ?`, [userId]);
            const parsed = JSON.parse(row?.ignored_bots || '[]');
            this.ignoredBotsMap.set(
                userId,
                new Set(Array.isArray(parsed) ? parsed.map((b) => String(b).toLowerCase().trim()).filter(Boolean) : [])
            );
        } catch (_) {
            this.ignoredBotsMap.set(userId, new Set());
        }
    }

    _getViewerMap(userId) {
        if (!this.activeViewersDB.has(userId)) this.activeViewersDB.set(userId, new Map());
        return this.activeViewersDB.get(userId);
    }

    /**
     * Calcule la liste active (< 5 min) et purge les entrées obsolètes (> 30 min)
     */
    getActiveSnapshot(userId, now = Date.now()) {
        if (!this.activeViewersDB.has(userId)) {
            return { viewers: [], count: 0 };
        }
        const viewerMap = this.activeViewersDB.get(userId);
        const ignoredSet = this.ignoredBotsMap.get(userId);
        const list = [];

        for (const [key, viewer] of viewerMap.entries()) {
            const lowerName = viewer.name.toLowerCase();
            if (ignoredSet && ignoredSet.has(lowerName)) {
                viewerMap.delete(key);
                continue;
            }

            const age = now - viewer.lastSeen;
            if (age <= ACTIVE_WINDOW_MS) {
                list.push(viewer);
            } else if (age > STALE_PURGE_MS) {
                viewerMap.delete(key);
            }
        }

        return { viewers: list, count: list.length };
    }

    /**
     * Balayage automatique silencieux : met à jour les docks OBS même quand plus personne ne parle dans le chat
     */
    sweepAllUsers() {
        const now = Date.now();
        for (const userId of this.activeViewersDB.keys()) {
            const snapshot = this.getActiveSnapshot(userId, now);
            const prevCount = this.lastActiveCounts.get(userId);
            if (prevCount !== undefined && prevCount !== snapshot.count) {
                this.lastActiveCounts.set(userId, snapshot.count);
                this.context.sockets?.broadcastMemberList?.(userId, snapshot);
            }
        }
    }

    /**
     * Traite un tableau brut de spectateurs
     */
    processMembers(userId, platform, members) {
        if (!Array.isArray(members)) return;
        const viewerMap = this._getViewerMap(userId);
        const ignoredSet = this.ignoredBotsMap.get(userId);
        const now = Date.now();

        members.forEach(m => {
            if (!m || typeof m !== 'string') return;
            const trimmed = m.trim();
            if (!trimmed) return;
            const lower = trimmed.toLowerCase();
            if (ignoredSet && ignoredSet.has(lower)) return;
            viewerMap.set(`${platform}-${lower}`, { name: trimmed, platform, lastSeen: now });
        });

        const snapshot = this.getActiveSnapshot(userId, now);
        this.lastActiveCounts.set(userId, snapshot.count);
        this.context.sockets.broadcastMemberList(userId, snapshot);
    }

    handleMessage(userId, msg) {
        if (!msg || msg.isSelf) return;
        if (msg.author && msg.platform) {
            this.processMembers(userId, msg.platform, [msg.author]);
        }
    }
}

module.exports = ViewersDispatcher;
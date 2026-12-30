const Logger = require('../utils/Logger');
const PlatformDispatcher = require('./classes/PlatformDispatcher');

class PlatformManager {
    constructor(config, context) {
        this.config = config;
        this.context = context;
        this.masterInstances = new Map(); 
        this.userPlatforms = new Map();
        this.pendingInitializations = new Map();
        this.liveConnectedUsers = new Set();
        this.mediaIdleTimers = new Map();
        this.MEDIA_IDLE_TTL_MS = 16 * 60 * 1000;
        
        // Initialisation du dispatcher
        this.dispatcher = new PlatformDispatcher(this);
    }

    async loadModules(router) { 
        for (const [name, platformConfig] of Object.entries(this.config.platforms)) {
            if (!platformConfig.enabled) continue;
            try {
                const PlatformClass = require(`../../platforms/${name}`);
                const masterInstance = new PlatformClass(platformConfig, this.context, null);

                if (masterInstance.router) {
                    router.use(`/auth/${name}`, masterInstance.router);
                    
                    // ⚡ Délégation des événements au Dispatcher
                    masterInstance.on('oauth_force_disconnect', (userId) => this.dispatcher.handleForceDisconnect(name, userId));
                    masterInstance.on('oauth_success', async (userId) => await this.dispatcher.handleOAuthSuccess(name, userId));
                }
                this.masterInstances.set(name, masterInstance);
                Logger.info(`[PlatformManager] Squelette maître [${name.toUpperCase()}] raccordé.`);
            } catch (err) {
                Logger.error(`[PlatformManager] Échec chargement [${name}] :`, err.message);
            }
        }
    }

    _clearMediaIdleTimer(userId) {
        if (this.mediaIdleTimers.has(userId)) {
            clearTimeout(this.mediaIdleTimers.get(userId));
            this.mediaIdleTimers.delete(userId);
        }
    }

    _armMediaIdleTimer(userId) {
        this._clearMediaIdleTimer(userId);
        if (this.liveConnectedUsers.has(userId)) return;
        const timer = setTimeout(() => {
            this.mediaIdleTimers.delete(userId);
            if (!this.liveConnectedUsers.has(userId)) {
                this.destroyUserSession(userId);
            }
        }, this.MEDIA_IDLE_TTL_MS);
        if (typeof timer.unref === 'function') timer.unref();
        this.mediaIdleTimers.set(userId, timer);
    }

    _promoteToLiveConnections(userId) {
        if (this.liveConnectedUsers.has(userId)) return;
        const userMap = this.userPlatforms.get(userId);
        if (!userMap) return;
        this._clearMediaIdleTimer(userId);
        const currentlyOnAir = Boolean(this.context?.onAirManager?.getState?.(userId));

        for (const [name, instance] of userMap.entries()) {
            if (instance._hasCredentials && instance._liveEnabled !== false && !instance._liveConnected) {
                instance.connect();
                instance._liveConnected = true;
                Logger.info(`[PlatformManager] Module [${name.toUpperCase()}] promu en écoute temps réel pour User ${userId}.`);
                if (currentlyOnAir && instance.config?.dependsOnAir && typeof instance.onAirWakeUp === 'function') {
                    instance.onAirWakeUp();
                }
            }
        }
        this.liveConnectedUsers.add(userId);
    }

    async initializeUserSession(userId, options = {}) {
        const connectLive = options.connectLive !== false;
        Logger.info(`[PlatformManager] Initialisation session ID: ${userId} (connectLive=${connectLive})...`);

        if (this.userPlatforms.has(userId)) {
            if (connectLive) {
                this._promoteToLiveConnections(userId);
            } else if (!this.liveConnectedUsers.has(userId)) {
                this._armMediaIdleTimer(userId);
            }
            return true;
        }

        // Déduplication des initialisations concurrentes (ex: WebSocket + iframe Régie au démarrage d'OBS)
        if (this.pendingInitializations.has(userId)) {
            const ready = await this.pendingInitializations.get(userId);
            if (connectLive) {
                this._promoteToLiveConnections(userId);
            } else if (!this.liveConnectedUsers.has(userId)) {
                this._armMediaIdleTimer(userId);
            }
            return ready;
        }

        const initPromise = (async () => {
            const userMap = new Map();
            let atLeastOneReady = false;
            const currentlyOnAir = Boolean(this.context?.onAirManager?.getState?.(userId));

            for (const [name, platformConfig] of Object.entries(this.config.platforms)) {
                if (!platformConfig.enabled) continue;
                try {
                    const PlatformClass = require(`../../platforms/${name}`);
                    const instance = new PlatformClass(platformConfig, this.context, userId);

                    const isSdkReady = await instance.init();
                    if (!isSdkReady) continue;

                    const hasLiveCreds = await instance.loadUserCredentials(userId);
                    let hasMediaCreds = Boolean(hasLiveCreds);

                    if (!hasLiveCreds && typeof instance.loadMediaCredentials === 'function') {
                        hasMediaCreds = Boolean(await instance.loadMediaCredentials(userId));
                    }

                    instance._hasCredentials = hasMediaCreds;
                    instance._liveEnabled = Boolean(hasLiveCreds);
                    instance._liveConnected = false;

                    if (hasLiveCreds) {
                        atLeastOneReady = true;
                        if (connectLive) {
                            instance.connect();
                            instance._liveConnected = true;
                            Logger.info(`[PlatformManager] Module [${name.toUpperCase()}] opérationnel pour User ${userId}.`);
                            if (currentlyOnAir && instance.config?.dependsOnAir && typeof instance.onAirWakeUp === 'function') {
                                instance.onAirWakeUp();
                            }
                        } else {
                            Logger.info(`[PlatformManager] Module [${name.toUpperCase()}] initialisé en mode API média passif pour User ${userId}.`);
                        }
                    } else if (hasMediaCreds) {
                        atLeastOneReady = true;
                        Logger.info(`[PlatformManager] Module [${name.toUpperCase()}] initialisé avec directs en pause (Régie OBS active) pour User ${userId}.`);
                    }
                    userMap.set(name, instance);
                } catch (error) { Logger.error(`[PlatformManager] Erreur :`, error.message); }
            }

            this.userPlatforms.set(userId, userMap);
            if (connectLive) {
                this.liveConnectedUsers.add(userId);
                this._clearMediaIdleTimer(userId);
            } else {
                this._armMediaIdleTimer(userId);
            }
            return atLeastOneReady;
        })();

        this.pendingInitializations.set(userId, initPromise);
        try {
            return await initPromise;
        } finally {
            this.pendingInitializations.delete(userId);
        }
    }

    /**
     * Applique immédiatement à chaud la mise en pause ou la reprise des directs d'une plateforme,
     * tout en maintenant l'accès passif aux Clips/Shorts de la Régie OBS.
     */
    async setPlatformLiveEnabled(userId, platformName, enabled) {
        const userMap = this.userPlatforms.get(userId);
        if (!userMap || !userMap.has(platformName)) {
            return true;
        }

        const instance = userMap.get(platformName);
        if (!enabled) {
            instance._liveEnabled = false;
            instance._liveConnected = false;
            if (typeof instance.disconnectLive === 'function') {
                instance.disconnectLive();
            } else if (typeof instance.onAirSleep === 'function') {
                instance.onAirSleep();
            }
            if (typeof instance.loadMediaCredentials === 'function') {
                instance._hasCredentials = Boolean(await instance.loadMediaCredentials(userId));
            }
            this.context?.onAirManager?.setPlatformLiveState?.(userId, platformName, false);
            Logger.info(`[PlatformManager] ⏸️ Directs [${platformName.toUpperCase()}] mis en pause à chaud pour User ${userId} (Régie OBS maintenue).`);
            return true;
        }

        const hasCreds = await instance.loadUserCredentials(userId);
        instance._hasCredentials = Boolean(hasCreds);
        instance._liveEnabled = Boolean(hasCreds);

        if (hasCreds && this.liveConnectedUsers.has(userId)) {
            instance.connect();
            instance._liveConnected = true;
            if (this.context?.onAirManager?.getState?.(userId) && instance.config?.dependsOnAir && typeof instance.onAirWakeUp === 'function') {
                instance.onAirWakeUp();
            }
            Logger.info(`[PlatformManager] ▶️ Directs [${platformName.toUpperCase()}] réactivés à chaud pour User ${userId}.`);
        }
        return hasCreds;
    }

    /**
     * ⚡ Interroge dynamiquement toutes les plateformes actives d'un utilisateur pour consolider leurs métriques
     */
    async getMetrics(userId) {
        const userMap = this.userPlatforms.get(userId);
        if (!userMap) return {};

        const entries = await Promise.all(
            Array.from(userMap.entries()).map(async ([name, instance]) => {
                if (instance._liveEnabled === false) return [name, null];
                const data = await instance.getMetrics();
                return [name, data];
            })
        );

        const results = {};
        for (const [name, data] of entries) {
            if (data) results[name] = data;
        }
        return results;
    }

    getPlatformInstance(userId, platformName) { return this.userPlatforms.get(userId)?.get(platformName); }

    destroyUserSession(userId) {
        this._clearMediaIdleTimer(userId);
        this.liveConnectedUsers.delete(userId);

        const userMap = this.userPlatforms.get(userId);
        if (!userMap) return;

        for (const [name, instance] of userMap.entries()) {
            instance.destroy(); // ⚡ Destruction mémoire via BasePlatform
        }
        this.userPlatforms.delete(userId);
        
        // Purge totale du canal de communication de cet utilisateur
        this.context.eventBus.clearUser(userId);
        
        Logger.info(`[PlatformManager] ✅ Session de l'utilisateur ${userId} libérée de la RAM.`);
    }
}
module.exports = PlatformManager;
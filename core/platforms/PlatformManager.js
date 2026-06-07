const Logger = require('../utils/Logger');

class PlatformManager {
    constructor(config) {
        this.config = config;
        this.masterInstances = new Map(); // Pour les routeurs OAuth globaux
        this.userPlatforms = new Map();   // Pour les WebSockets / Tchats isolés par utilisateur
    }

    async loadModules(app, dispatchers, onRollback) {
        this.dispatchers = dispatchers;
        this.onRollback = onRollback;

        for (const [name, platformConfig] of Object.entries(this.config.platforms)) {
            if (!platformConfig.enabled) continue;

            try {
                const PlatformClass = require(`../../platforms/${name}`);
                const masterInstance = new PlatformClass(platformConfig);

                if (masterInstance.router) {
                    Logger.info(`[PlatformManager] Montage du routeur OAuth Maître pour /auth/${name}`);
                    app.use(`/auth/${name}`, masterInstance.router);

                    // ⚡ MAGIE DU DÉCOUPLAGE : Le Maître OAuth délègue l'allumage aux sous-instances
                    masterInstance.on('oauth_success', async (userId) => {
                        const userInst = this.getPlatformInstance(userId, name);
                        if (userInst) {
                            await userInst.loadUserCredentials(userId);
                            userInst.onAirSleep(); // Synchronisation propre
                        } else {
                            this.initializeUserSession(userId); // Premier réveil
                        }
                    });

                    masterInstance.on('oauth_force_disconnect', (userId) => {
                        const userInst = this.getPlatformInstance(userId, name);
                        if (userInst) userInst.disconnect();
                    });
                }

                this.masterInstances.set(name, masterInstance);
                Logger.info(`[PlatformManager] Squelette maître [${name.toUpperCase()}] raccordé.`);
            } catch (err) {
                Logger.error(`[PlatformManager] Échec critique chargement [${name}] :`, err.message);
            }
        }
    }

    async initializeUserSession(userId) {
        Logger.info(`[PlatformManager] Initialisation des connexions pour l'utilisateur ID: ${userId}...`);
        if (this.userPlatforms.has(userId)) return true;

        const userMap = new Map();
        let atLeastOneReady = false;

        for (const [name, platformConfig] of Object.entries(this.config.platforms)) {
            if (!platformConfig.enabled) continue;
            try {
                // Double remontée (../../) pour atteindre le dossier platforms à la racine
                const PlatformClass = require(`../../platforms/${name}`);
                const instance = new PlatformClass(platformConfig);

                instance.removeAllListeners();
                
                // 🔒 INJECTION DE L'ID : Chaque événement remonte avec l'empreinte de son créateur
                instance.on('message', (payload) => this.dispatchers.message(userId, payload));
                instance.on('members', (payload) => this.dispatchers.members(userId, payload));
                instance.on('event', (payload) => this.dispatchers.event(userId, payload));
                instance.on('rollback', () => {
                    Logger.warn(`[PlatformManager] Rollback pour User ${userId} sur [${name}]`);
                    instance.onAirSleep();
                    this.onRollback(userId);
                });

                const isSdkReady = await instance.init();
                if (!isSdkReady) continue;

                const hasCredentials = await instance.loadUserCredentials(userId);
                if (hasCredentials) {
                    instance.connect(userId);
                    atLeastOneReady = true;
                    Logger.info(`[PlatformManager] Module [${name.toUpperCase()}] opérationnel pour User ${userId}.`);
                } else {
                    Logger.warn(`[PlatformManager] Module [${name.toUpperCase()}] en attente OAuth pour User ${userId}.`);
                }
                userMap.set(name, instance);
            } catch (error) {
                Logger.error(`[PlatformManager] Erreur initialisation User ${userId} sur [${name}] :`, error.message);
            }
        }

        this.userPlatforms.set(userId, userMap);
        return atLeastOneReady;
    }

    toggleLiveStates(userId, online) {
        let allOk = true;
        const userMap = this.userPlatforms.get(userId);
        if (!userMap) return false;

        const activatedThisSession = [];

        for (const [name, instance] of userMap.entries()) {
            if (online) {
                if (!this.config.platforms[name].dependsOnAir) continue;
                const success = instance.onAirWakeUp();
                if (!success) {
                    allOk = false;
                    break;
                }
                activatedThisSession.push(instance);
            } else {
                if (!this.config.platforms[name].dependsOnAir) continue;
                instance.onAirSleep();
            }
        }

        if (online && !allOk) {
            Logger.error(`[PlatformManager] Allumage avorté pour User ${userId}. Rollback...`);
            activatedThisSession.forEach(inst => inst.onAirSleep());
            return false;
        }
        return true;
    }

    getPlatformInstance(userId, platformName) {
        return this.userPlatforms.get(userId)?.get(platformName);
    }

    /**
     * 🗑️ GARBAGE COLLECTOR : Détruit proprement les instances d'un utilisateur inactif
     */
    destroyUserSession(userId) {
        const userMap = this.userPlatforms.get(userId);
        if (!userMap) return;

        Logger.info(`[PlatformManager] 🧹 Purge mémoire en cours pour l'utilisateur ID: ${userId}`);
        
        for (const [name, instance] of userMap.entries()) {
            try {
                instance.disconnect(); // Force l'arrêt des écoutes IRC, WebSockets et Polling
                instance.removeAllListeners();
            } catch (e) {
                Logger.error(`[PlatformManager] Erreur lors de la purge de [${name}] (User ${userId}) :`, e.message);
            }
        }

        // Suppression de la référence pour libérer la RAM
        this.userPlatforms.delete(userId);
        Logger.info(`[PlatformManager] ✅ Session de l'utilisateur ${userId} totalement effacée de la mémoire.`);
    }
}

module.exports = PlatformManager;
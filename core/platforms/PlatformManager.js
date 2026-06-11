const Logger = require('../utils/Logger');

class PlatformManager {
    constructor(config, context) {
        this.config = config;
        this.context = context; // ⚡ Injection du contexte (EventBus)
        this.masterInstances = new Map(); 
        this.userPlatforms = new Map();
    }

    async loadModules(app) { // ⚡ Fini les dispatchers en paramètres !
        for (const [name, platformConfig] of Object.entries(this.config.platforms)) {
            if (!platformConfig.enabled) continue;
            try {
                const PlatformClass = require(`../../platforms/${name}`);
                const masterInstance = new PlatformClass(platformConfig, this.context, null);

                if (masterInstance.router) {
                    app.use(`/auth/${name}`, masterInstance.router);
                    
                    masterInstance.on('oauth_force_disconnect', (userId) => {
                        const userMap = this.userPlatforms.get(userId);
                        if (userMap && userMap.has(name)) {
                            userMap.get(name).destroy(); 
                            userMap.delete(name);
                        }
                    });

                    masterInstance.on('oauth_success', async (userId) => {
                        const userMap = this.userPlatforms.get(userId);
                        if (userMap && userMap.has(name)) {
                            // Si la plateforme tournait déjà, on la redémarre activement
                            const userInst = userMap.get(name);
                            await userInst.loadUserCredentials(userId);
                            userInst.disconnect();
                            userInst.connect();
                        } else {
                            // Si elle avait été purgée, on refait une initialisation propre
                            this.initializeUserSession(userId);
                        }
                    });
                }
                this.masterInstances.set(name, masterInstance);
                Logger.info(`[PlatformManager] Squelette maître [${name.toUpperCase()}] raccordé.`);
            } catch (err) {
                Logger.error(`[PlatformManager] Échec chargement [${name}] :`, err.message);
            }
        }
    }

    async initializeUserSession(userId) {
        Logger.info(`[PlatformManager] Initialisation session ID: ${userId}...`);
        if (this.userPlatforms.has(userId)) return true;

        const userMap = new Map();
        let atLeastOneReady = false;

        for (const [name, platformConfig] of Object.entries(this.config.platforms)) {
            if (!platformConfig.enabled) continue;
            try {
                const PlatformClass = require(`../../platforms/${name}`);
                const instance = new PlatformClass(platformConfig, this.context, userId); // ⚡ On passe l'ID

                const isSdkReady = await instance.init();
                if (!isSdkReady) continue;

                if (await instance.loadUserCredentials(userId)) {
                    instance.connect(); // Fini de passer l'userId en paramètre ici
                    atLeastOneReady = true;
                    Logger.info(`[PlatformManager] Module [${name.toUpperCase()}] opérationnel pour User ${userId}.`);
                }
                userMap.set(name, instance);
            } catch (error) { Logger.error(`[PlatformManager] Erreur :`, error.message); }
        }

        this.userPlatforms.set(userId, userMap);
        return atLeastOneReady;
    }

    /**
     * ⚡ Interroge dynamiquement toutes les plateformes actives d'un utilisateur pour consolider leurs métriques
     */
    async getMetrics(userId) {
        const userMap = this.userPlatforms.get(userId);
        if (!userMap) return {};

        const results = {};
        for (const [name, instance] of userMap.entries()) {
            const data = await instance.getMetrics();
            if (data) {
                results[name] = data;
            }
        }
        return results; // Ex: { twitch: { viewers: 50, gameName: '...' }, youtube: { ... } }
    }

    getPlatformInstance(userId, platformName) { return this.userPlatforms.get(userId)?.get(platformName); }

    destroyUserSession(userId) {
        const userMap = this.userPlatforms.get(userId);
        if (!userMap) return;

        for (const [name, instance] of userMap.entries()) {
            instance.destroy(); // ⚡ Destruction mémoire via BasePlatform
        }
        this.userPlatforms.delete(userId);
        Logger.info(`[PlatformManager] ✅ Session de l'utilisateur ${userId} libérée de la RAM.`);
    }
}
module.exports = PlatformManager;
const Logger = require('./utils/Logger');

class PluginManager {
    constructor(context, configPlugins) {
        this.context = context;
        this.plugins = [];

        // On itère sur la clé de configuration (ex: "features" ou "plugins" dans le config.json)
        for (const [name, isEnabled] of Object.entries(configPlugins)) {
            if (isEnabled) {
                try {
                    // On cherche le plugin dans son sous-dossier dédié (en minuscules)
                    const folderName = name.toLowerCase();
                    const PluginClass = require(`../plugins/${folderName}/${name}Plugin`);
                    this.plugins.push(new PluginClass(this.context));
                    Logger.info(`[PluginManager] 🧩 Plugin chargé : ${name}Plugin`);
                } catch (err) {
                    Logger.error(`[PluginManager] ❌ Échec plugin ${name} :`, err.message);
                }
            }
        }
    }

    registerRoutes(router, isAuthenticated) {
        this.plugins.forEach(p => p.registerRoutes(router, isAuthenticated));
    }

    registerSocket(socket, userId) {
        this.plugins.forEach(p => p.registerSocket(socket, userId));
    }

    onUserActive(userId) {
        this.plugins.forEach(p => p.onUserActive(userId));
    }

    onUserInactive(userId) {
        this.plugins.forEach(p => p.onUserInactive(userId));
    }

    /**
     * Fusionne tous les dispatchers des plugins en un seul objet pour PlatformManager
     */
    getAggregatedDispatchers() {
        const dispatchers = { message: [], event: [], members: [] };

        this.plugins.forEach(p => {
            const pd = p.getDispatchers();
            if (pd.message) dispatchers.message.push(pd.message);
            if (pd.event) dispatchers.event.push(pd.event);
            if (pd.members) dispatchers.members.push(pd.members);
        });

        return {
            message: (userId, msg) => dispatchers.message.forEach(fn => fn(userId, msg)),
            event: async (userId, ev) => { for (const fn of dispatchers.event) await fn(userId, ev); },
            members: (userId, payload) => dispatchers.members.forEach(fn => fn(userId, payload))
        };
    }
}

module.exports = PluginManager;
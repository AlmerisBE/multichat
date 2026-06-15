const Logger = require('../utils/Logger');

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
                    const PluginClass = require(`../../plugins/${folderName}/${name}Plugin`);
                    this.plugins.push(new PluginClass(this.context));
                    Logger.info(`[PluginManager] 🧩 Plugin chargé : ${name}Plugin`);
                } catch (err) {
                    Logger.error(`[PluginManager] ❌ Échec plugin ${name} :`, err.message);
                }
            }
        }
    }

    registerRoutes(router, isAuthenticated, requirePermission) {
        this.plugins.forEach(p => p.registerRoutes(router, isAuthenticated, requirePermission));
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
}

module.exports = PluginManager;
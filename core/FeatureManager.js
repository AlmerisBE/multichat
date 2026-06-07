class FeatureManager {
    constructor(context, configFeatures) {
        this.context = context;
        this.features = [];

        for (const [name, isEnabled] of Object.entries(configFeatures)) {
            if (isEnabled) {
                try {
                    const FeatureClass = require(`../features/${name}Feature`);
                    this.features.push(new FeatureClass(this.context));
                    console.log(`[FeatureManager] 🧩 Plugin chargé : ${name}Feature`);
                } catch (err) {
                    console.error(`[FeatureManager] ❌ Échec plugin ${name} :`, err.message);
                }
            }
        }
    }

    registerRoutes(router, isAuthenticated) {
        this.features.forEach(f => f.registerRoutes(router, isAuthenticated));
    }

    registerSocket(socket, userId) {
        this.features.forEach(f => f.registerSocket(socket, userId));
    }

    onUserActive(userId) {
        this.features.forEach(f => f.onUserActive(userId));
    }

    onUserInactive(userId) {
        this.features.forEach(f => f.onUserInactive(userId));
    }

    /**
     * Fusionne tous les dispatchers des modules en un seul objet pour PlatformManager
     */
    getAggregatedDispatchers() {
        const dispatchers = { message: [], event: [], members: [] };

        this.features.forEach(f => {
            const fd = f.getDispatchers();
            if (fd.message) dispatchers.message.push(fd.message);
            if (fd.event) dispatchers.event.push(fd.event);
            if (fd.members) dispatchers.members.push(fd.members);
        });

        return {
            message: (userId, msg) => dispatchers.message.forEach(fn => fn(userId, msg)),
            event: async (userId, ev) => { for (const fn of dispatchers.event) await fn(userId, ev); },
            members: (userId, payload) => dispatchers.members.forEach(fn => fn(userId, payload))
        };
    }
}

module.exports = FeatureManager;
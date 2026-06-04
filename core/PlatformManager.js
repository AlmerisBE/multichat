class PlatformManager {
    constructor(config) {
        this.config = config;
        this.platforms = new Map();
    }

    async loadModules(app, dispatchers, onRollback) {
        for (const [name, platformConfig] of Object.entries(this.config.platforms)) {
            if (!platformConfig.enabled) continue;

            try {
                // Instanciation dynamique de la classe
                const PlatformClass = require(`../platforms/${name}`);
                const instance = new PlatformClass(platformConfig);

                if (instance.router) {
                    console.log(`[PlatformManager] Montage du routeur OAuth pour /auth/${name}`);
                    app.use(`/auth/${name}`, instance.router);
                }

                // Initialisation (Authentification, BDD...)
                const ready = await instance.init();
                
                // Branchement des écouteurs standardisés de la classe de base
                instance.on('message', dispatchers.message);
                instance.on('members', dispatchers.members);
                instance.on('event', dispatchers.event);
                instance.on('rollback', onRollback);

                if (ready) {
                    instance.connect();
                }

                this.platforms.set(name, instance);
                console.log(`[PlatformManager] Module [${name.toUpperCase()}] chargé avec succès.`);
            } catch (err) {
                console.error(`[PlatformManager] Échec du chargement de [${name}] :`, err.message);
            }
        }
    }

    /**
     * Dispatcher de crise : Réveille ou endort les modules dépendants du direct
     */
    toggleLiveStates(online) {
        let allOk = true;
        const activatedThisSession = [];

        for (const [name, instance] of this.platforms.entries()) {
            if (!this.config.platforms[name].dependsOnAir) continue;

            if (online) {
                const success = instance.onAirWakeUp();
                if (!success) {
                    allOk = false;
                    break;
                }
                activatedThisSession.push(instance);
            } else {
                instance.onAirSleep();
            }
        }

        // Sécurité Transactionnelle intégrée (Rollback)
        if (online && !allOk) {
            console.error(`[PlatformManager] Allumage avorté. Rollback général...`);
            activatedThisSession.forEach(instance => instance.onAirSleep());
            return false;
        }

        return true;
    }
}

module.exports = PlatformManager;
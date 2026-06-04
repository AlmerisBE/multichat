class PlatformManager {
    constructor(config) {
        this.config = config;
        this.platforms = new Map();
    }

async loadModules(app, dispatchers, onRollback) {
        for (const [name, platformConfig] of Object.entries(this.config.platforms)) {
            if (!platformConfig.enabled) continue;

            try {
                // Instanciation dynamique via le package.json local du répertoire
                const PlatformClass = require(`../platforms/${name}`);
                const instance = new PlatformClass(platformConfig);

                // Branchement immédiat du routeur Express s'il existe (OAuth)
                if (instance.router) {
                    console.log(`[PlatformManager] Montage du routeur OAuth pour /auth/${name}`);
                    app.use(`/auth/${name}`, instance.router);
                }

                // Branchement des écouteurs standardisés de la classe de base
                instance.on('message', dispatchers.message);
                instance.on('members', dispatchers.members);
                instance.on('event', dispatchers.event);

                // 🛡️ REPLI SÉCURISÉ : Si une plateforme demande un rollback, on la force d'abord
                // à nettoyer son état local d'allumage avant d'enclencher le repli général.
                instance.on('rollback', () => {
                    console.warn(`[PlatformManager] Ordre de Rollback reçu de [${name.toUpperCase()}]. Nettoyage forcé...`);
                    instance.onAirSleep(); // Restaure l'état de l'instance (this.isOnAir = false + arrêt des boucles)
                    onRollback();          // Déclenche le interrupteur de crise dans server.js
                });

                // Initialisation asynchrone stricte (Authentification, vérification BDD...)
                const ready = await instance.init();
                
                if (ready) {
                    instance.connect();
                    this.platforms.set(name, instance);
                    console.log(`[PlatformManager] Module [${name.toUpperCase()}] chargé et connecté avec succès.`);
                } else {
                    console.warn(`[PlatformManager] Module [${name.toUpperCase()}] ignoré : Échec de l'initialisation (Tokens manquants ou expirés).`);
                }

            } catch (err) {
                console.error(`[PlatformManager] Échec critique du chargement de [${name}] :`, err.message);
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
            if (online) {
                // Lors de l'allumage, seules les plateformes dépendantes se réveillent
                if (!this.config.platforms[name].dependsOnAir) continue;

                const success = instance.onAirWakeUp();
                if (!success) {
                    allOk = false;
                    break;
                }
                activatedThisSession.push(instance);
            } else {
                // 🛑 EXTINCTION CIBLÉE : Seules les plateformes dépendantes du direct s'endorment.
                // Les plateformes fournissant le signal (comme Twitch EventSub) restent en alerte permanente.
                if (!this.config.platforms[name].dependsOnAir) continue;
                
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
class PlatformManager {
    constructor(config) {
        this.config = config;
        this.platforms = new Map();
    }

    /**
     * Phase 1 : Instanciation de l'ossature des classes et raccordement Express (Au boot du serveur)
     */
    async loadModules(app, dispatchers, onRollback) {
        for (const [name, platformConfig] of Object.entries(this.config.platforms)) {
            if (!platformConfig.enabled) continue;

            try {
                // Instanciation dynamique via le package.json du répertoire
                const PlatformClass = require(`../platforms/${name}`);
                const instance = new PlatformClass(platformConfig);

                // Branchement immédiat du routeur Express s'il existe (Routes OAuth locales de callback)
                if (instance.router) {
                    console.log(`[PlatformManager] Montage du routeur OAuth pour /auth/${name}`);
                    app.use(`/auth/${name}`, instance.router);
                }

                // 🧼 SÉCURITÉ ANTI-DUPLICATION : On nettoie les reliquats d'écouteurs avant tout ré-attachement
                instance.removeAllListeners('message');
                instance.removeAllListeners('members');
                instance.removeAllListeners('event');
                instance.removeAllListeners('rollback');

                // Branchement des écouteurs standardisés vers l'orchestrateur central
                instance.on('message', dispatchers.message);
                instance.on('members', dispatchers.members);
                instance.on('event', dispatchers.event);
                
                instance.on('rollback', () => {
                    console.warn(`[PlatformManager] Ordre de Rollback reçu de [${name.toUpperCase()}]. Nettoyage de session...`);
                    instance.onAirSleep();
                    onRollback();
                });

                // On stocke l'ossature du module en mémoire vive
                this.platforms.set(name, instance);
                console.log(`[PlatformManager] Squelette de plateforme [${name.toUpperCase()}] raccordé.`);

            } catch (err) {
                console.error(`[PlatformManager] Échec critique du chargement de [${name}] :`, err.message);
            }
        }
    }

    /**
     * Phase 2 : Injection dynamique des jetons et allumage des passerelles (À l'identification de l'utilisateur)
     * @param {number} userId - L'identifiant de l'utilisateur issu de la session Express
     * @returns {Promise<boolean>} True si au moins une plateforme est parée
     */
    async initializeUserSession(userId) {
        console.log(`[PlatformManager] Initialisation des connexions pour l'utilisateur ID: ${userId}...`);
        let atLeastOneReady = false;

        for (const [name, instance] of this.platforms.entries()) {
            try {
                // 1. Initialisation des composants statiques du SDK de la plateforme
                const isSdkReady = await instance.init();
                if (!isSdkReady) continue;

                // 2. Chargement dynamique des identifiants et jetons OAuth de cet utilisateur depuis SQLite
                const hasCredentials = await instance.loadUserCredentials(userId);
                
                if (hasCredentials) {
                    // 3. Connexion au réseau passif (ex: IRC Twitch de lecture ou boucle de polling passive)
                    instance.connect(userId);
                    atLeastOneReady = true;
                    console.log(`[PlatformManager] Module [${name.toUpperCase()}] pleinement opérationnel pour l'utilisateur ${userId}.`);
                } else {
                    console.warn(`[PlatformManager] Module [${name.toUpperCase()}] en attente d'authentification OAuth pour l'utilisateur ${userId}.`);
                }
            } catch (error) {
                console.error(`[PlatformManager] Erreur d'initialisation de session utilisateur sur [${name}] :`, error.message);
            }
        }

        return atLeastOneReady;
    }

    /**
     * Dispatcher de crise : Réveille ou endort les modules dépendants du direct
     */
    toggleLiveStates(online) {
        let allOk = true;
        const activatedThisSession = [];

        for (const [name, instance] of this.platforms.entries()) {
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
            console.error(`[PlatformManager] Allumage avorté. Rollback général...`);
            activatedThisSession.forEach(instance => instance.onAirSleep());
            return false;
        }

        return true;
    }
}

module.exports = PlatformManager;
const express = require('express');
const http = require('http');
const db = require('./database/DatabaseManager');
const MigrationRunner = require('./database/MigrationRunner');
const SocketHandler = require('./sockets/SocketHandler');
const PlatformManager = require('./platforms/PlatformManager');
const SessionManager = require('./auth/SessionManager');
const OnAirManager = require('./platforms/OnAirManager');
const RouterManager = require('./routes/RouterManager');
const PluginManager = require('./plugins/PluginManager');
const ModuleManager = require('./modules/ModuleManager');
const EventBus = require('./events/EventBus');
const Logger = require('./utils/Logger');
const ActivityRepository = require('../plugins/activity/classes/ActivityRepository');

class FocalApp {
    /**
     * @param {Object} config - Configuration globale issue de config.json
     */
    constructor(config) {
        this.config = config;
        // Initialisation des dépendances HTTP fondamentales
        this.expressApp = express();
        this.httpServer = http.createServer(this.expressApp);
        this.activityRepo = new ActivityRepository(db);
    }

    /**
     * Point d'entrée principal : Orchestre toutes les étapes d'amorçage
     */
    async start() {
        Logger.info("[FocalApp] 🚀 Séquence d'amorçage initiée...");
        // On exige que la base de données soit migrée et à jour AVANT de lancer les managers
        const migrator = new MigrationRunner(db);
        await migrator.run();
        
        this._initializeManagers();
        this._setupMiddlewares();
        this._setupRoutes();
        this._setupSockets();
        await this._loadPluginDependencies();

        const port = this.config.PORT || 3000;
        this.httpServer.listen(port, () => {
            Logger.info(`[FocalApp] ✅ Focal SaaS (OOP/Plugin) opérationnel sur le port ${port}.`);
        });
    }

    /**
     * ÉTAPE 1 : Instanciation du contexte global et des managers
     * @private
     */
    _initializeManagers() {
        this.eventBus = new EventBus();
        // Création du Bus Global
        this.sockets = new SocketHandler(this.httpServer);
        this.sessionManager = new SessionManager();

        this.appContext = {
            db,
            sockets: this.sockets,
            eventBus: this.eventBus,
            sessionManager: this.sessionManager,
            config: this.config
        };
        // OnAirManager prend désormais eventBus
        this.onAirManager = new OnAirManager({
            states: new Map(),
            getOnAirState: function (id) { return this.states.get(id) || false; },
            setOnAirState: function (id, st) { this.states.set(id, st); }
        }, this.sockets, this.eventBus);
        this.appContext.onAirManager = this.onAirManager;

        // PlatformManager prend le contexte global
        this.platforms = new PlatformManager(this.config, this.appContext);
        this.appContext.platforms = this.platforms;

        this.moduleManager = new ModuleManager(this.appContext);
        this.appContext.moduleManager = this.moduleManager;

        this.pluginManager = new PluginManager(this.appContext, this.config.plugins);
        this.appContext.pluginManager = this.pluginManager;
    }

    /**
     * ÉTAPE 2 : Configuration d'Express et des Sessions
     * @private
     */
    _setupMiddlewares() {
        // On indique à Express de faire confiance au Reverse Proxy (Nginx)
        // Indispensable pour que express-rate-limit lise la bonne adresse IP
        this.expressApp.set('trust proxy', 1);
        this.sessionMiddleware = this.sessionManager.createMiddleware();
        // On augmente la limite à 5MB pour tolérer les images Base64
        this.expressApp.use(express.json({ limit: '5mb' }));
        this.expressApp.use(express.urlencoded({ extended: true, limit: '5mb' }));
        this.expressApp.use(this.sessionMiddleware);
    }

    /**
     * ÉTAPE 3 : Injection du routeur dans l'application
     * @private
     */
    _setupRoutes() {
        this.routerManager = new RouterManager(this.appContext, this.config);
        this.expressApp.use('/', this.routerManager.getRouter());
    }

    /**
     * ÉTAPE 4 : Câblage des événements Socket.io et de la gestion de présence
     * @private
     */
    _setupSockets() {
        const activityProvider = this.config.plugins?.Activity
            ? null
            : (userId) => this.activityRepo.getRecentEvents(userId, 50);

        this.sockets.init(
            this.sessionMiddleware,
            (userId) => this.onAirManager.getState(userId),
            activityProvider,
            (userId) => this.onAirManager.setManualState(userId, !this.onAirManager.getState(userId)),
            (userId) => {
                this.sessionManager.handleUserActive(userId);
                this.moduleManager.onUserActive(userId);
                this.pluginManager.onUserActive(userId);
                this.platforms.initializeUserSession(userId);
            },
            (userId) => this.sessionManager.handleUserInactive(userId, (id) => {
                this.onAirManager.toggleState(id, false);
                this.platforms.destroyUserSession(id);
                this.moduleManager.onUserInactive(id);
                this.pluginManager.onUserInactive(id);
            }),
            async (widgetKey) => {
                const user = await db.get(`SELECT id FROM users WHERE widget_key = ? AND is_banned = 0`, [widgetKey]);
                return user ? user.id : null;
            },
            (userId, isStreaming) => {
                Logger.info(`[OBS-BRIDGE] 📡 Signal d'encodage OBS Studio reçu (User ${userId}) : ${isStreaming ? 'STREAMING' : 'STOPPED'}`);
                this.onAirManager.setPlatformLiveState(userId, 'obs', isStreaming);
            }
        );

        // Connexion des WebSockets aux plugins
        this.sockets.io.on('connection', (socket) => {
            if (socket.request.session?.userId) {
                this.moduleManager.registerSocket(socket, socket.request.session.userId);
                this.pluginManager.registerSocket(socket, socket.request.session.userId);
            }
        });
    }

    /**
     * ÉTAPE 5 : Chargement des modules externes (Agnostique)
     * @private
     */
    async _loadPluginDependencies() {
        await this.platforms.loadModules(this.routerManager.getRouter());
    }

    /**
     * Arrêt gracieux (SIGTERM / SIGINT) : coupe proprement les flux, sockets, Redis et SQLite WAL
     */
    async stop() {
        Logger.info("[FocalApp] 🛑 Arrêt gracieux en cours...");
        if (this.platforms?.userPlatforms) {
            for (const userId of Array.from(this.platforms.userPlatforms.keys())) {
                this.platforms.destroyUserSession(userId);
            }
        }
        await new Promise((resolve) => {
            if (this.httpServer && typeof this.httpServer.close === 'function') {
                this.httpServer.close(() => resolve());
            } else {
                resolve();
            }
        });
        await Promise.allSettled([
            this.sockets?.close?.(),
            this.eventBus?.close?.(),
            this.sessionManager?.close?.(),
            db?.close?.()
        ]);
        Logger.info("[FocalApp] ✅ Ressources fermées proprement.");
    }
}

module.exports = FocalApp;
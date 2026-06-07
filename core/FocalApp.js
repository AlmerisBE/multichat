const express = require('express');
const http = require('http');
const db = require('./database/DatabaseManager');

const SocketManager = require('./sockets/SocketManager');
const PlatformManager = require('./platforms/PlatformManager');
const SessionManager = require('./auth/SessionManager');
const OnAirManager = require('./platforms/OnAirManager');
const RouterManager = require('./RouterManager');
const PluginManager = require('./PluginManager');
const Logger = require('./utils/Logger');

class FocalApp {
    /**
     * @param {Object} config - Configuration globale issue de config.json
     */
    constructor(config) {
        this.config = config;
        
        // Initialisation des dépendances HTTP fondamentales
        this.expressApp = express();
        this.httpServer = http.createServer(this.expressApp);
    }

    /**
     * Point d'entrée principal : Orchestre toutes les étapes d'amorçage
     */
    async start() {
        Logger.info("[FocalApp] 🚀 Séquence d'amorçage initiée...");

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
        this.sockets = new SocketManager(this.httpServer);
        this.platforms = new PlatformManager(this.config);
        this.sessionManager = new SessionManager();
        
        // Mock basique remplaçant l'ancien UserManager pour la démo de l'état OnAir
        this.onAirManager = new OnAirManager(this.platforms, {
            states: new Map(),
            getOnAirState: function(id) { return this.states.get(id) || false; },
            setOnAirState: function(id, st) { this.states.set(id, st); }
        }, this.sockets);

        // Assemblage du contexte injecté dans les plugins
        this.appContext = { 
            db, 
            sockets: this.sockets, 
            onAirManager: this.onAirManager, 
            platforms: this.platforms, 
            config: this.config 
        };

        this.pluginManager = new PluginManager(this.appContext, this.config.plugins);
        this.appContext.pluginManager = this.pluginManager; // Ajout au contexte une fois instancié
    }

    /**
     * ÉTAPE 2 : Configuration d'Express et des Sessions
     * @private
     */
    _setupMiddlewares() {
        this.expressApp.use(express.json());
        this.expressApp.use(express.urlencoded({ extended: true }));

        this.sessionMiddleware = this.sessionManager.createMiddleware();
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
        this.sockets.init(
            this.sessionMiddleware,
            (userId) => this.onAirManager.getState(userId), 
            (userId) => db.getRecentEvents(userId, 50),
            (userId) => this.onAirManager.toggleState(userId, !this.onAirManager.getState(userId)),
            (userId) => {
                this.sessionManager.handleUserActive(userId);
                this.pluginManager.onUserActive(userId);
                
                // Réveille les machines matérielles si le serveur a redémarré
                this.platforms.initializeUserSession(userId);
            },
            (userId) => this.sessionManager.handleUserInactive(userId, (id) => {
                this.onAirManager.toggleState(id, false);
                this.platforms.destroyUserSession(id);
                this.pluginManager.onUserInactive(id);
            })
        );

        // Connexion des WebSockets aux plugins
        this.sockets.io.on('connection', (socket) => {
            if (socket.request.session?.userId) {
                this.pluginManager.registerSocket(socket, socket.request.session.userId);
            }
        });
    }

    /**
     * ÉTAPE 5 : Chargement des modules externes (Twitch/YouTube) via les répartiteurs de plugins
     * @private
     */
    async _loadPluginDependencies() {
        await this.platforms.loadModules(
            this.expressApp, 
            this.pluginManager.getAggregatedDispatchers(), 
            (userId) => this.onAirManager.toggleState(userId, false)
        );
    }
}

module.exports = FocalApp;
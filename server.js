require('dotenv').config();
const express = require('express');
const http = require('http');
const config = require('./config.json');
const db = require('./core/DatabaseManager');

const SocketManager = require('./core/SocketManager');
const PlatformManager = require('./core/PlatformManager');
const RouterManager = require('./core/RouterManager');
const SessionManager = require('./core/SessionManager');
const OnAirManager = require('./core/OnAirManager');
const PluginManager = require('./core/PluginManager'); // ⚡ Import mis à jour

const app = express();
const server = http.createServer(app);

const sockets = new SocketManager(server);
const platforms = new PlatformManager(config);
const sessionManager = new SessionManager();
const onAirManager = new OnAirManager(platforms, {
    states: new Map(),
    getOnAirState: function(id) { return this.states.get(id) || false; },
    setOnAirState: function(id, st) { this.states.set(id, st); }
}, sockets);

// ⚡ Contexte Global partagé à tous les plugins
const appContext = { db, sockets, onAirManager, platforms, config };

// ⚡ Instanciation du PluginManager
const pluginManager = new PluginManager(appContext, config.plugins);
appContext.pluginManager = pluginManager; // On l'injecte dans le contexte global

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const sessionMiddleware = sessionManager.createMiddleware();
app.use(sessionMiddleware);

// Initialisation du Routeur central
app.use('/', new RouterManager(appContext).getRouter());

async function startServer() {
    sockets.init(
        sessionMiddleware,
        (userId) => onAirManager.getState(userId), 
        (userId) => db.getRecentEvents(userId, 50),
        (userId) => onAirManager.toggleState(userId, !onAirManager.getState(userId)),
        (userId) => {
            sessionManager.handleUserActive(userId);
            pluginManager.onUserActive(userId); // ⚡ Propagation aux plugins
        },
        (userId) => sessionManager.handleUserInactive(userId, (id) => {
            onAirManager.toggleState(id, false);
            platforms.destroyUserSession(id);
            pluginManager.onUserInactive(id); // ⚡ Propagation aux plugins
        })
    );

    // ⚡ Injection pour que les plugins s'attachent aux websockets
    sockets.io.on('connection', (socket) => {
        if (socket.request.session?.userId) pluginManager.registerSocket(socket, socket.request.session.userId);
    });

    // ⚡ On passe les dispatchers aggrégés du PluginManager
    await platforms.loadModules(app, pluginManager.getAggregatedDispatchers(), (userId) => onAirManager.toggleState(userId, false));

    server.listen(config.PORT || 3000, () => console.log(`🚀 Focal SaaS OOP/Plugin Architecture opérationnel.`));
}

startServer();
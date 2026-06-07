require('dotenv').config();
const express = require('express');
const http = require('http');
const config = require('./config.json');
const db = require('./core/DatabaseManager');

// Importation des gestionnaires (Managers)
const SocketManager = require('./core/SocketManager');
const PlatformManager = require('./core/PlatformManager');
const RouterManager = require('./core/RouterManager');
const UserManager = require('./core/UserManager');
const SessionManager = require('./core/SessionManager');
const DispatcherManager = require('./core/DispatcherManager');
const OnAirManager = require('./core/OnAirManager'); // ⚡ Nouvel import

const app = express();
const server = http.createServer(app);

// Instanciation des cœurs de l'application
const sockets = new SocketManager(server);
const platformManager = new PlatformManager(config);
const userManager = new UserManager();
const sessionManager = new SessionManager();

// ⚡ Instanciation du gestionnaire de direct
const onAirManager = new OnAirManager(platformManager, userManager, sockets);
// ⚡ Instanciation du gestionnaire d'événements
const dispatcherManager = new DispatcherManager(sockets, userManager, onAirManager);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Création du middleware depuis le manager
const sessionMiddleware = sessionManager.createMiddleware();
app.use(sessionMiddleware);

// --- ROUTAGE INJECTÉ AVEC ID ---
const routingContext = {
    onAirManager: onAirManager, // ⚡ On transmet l'instance au routeur
    platforms: platformManager 
};

const routerManager = new RouterManager(routingContext);
app.use('/', routerManager.getRouter());

// --- INITIALISATION MULTI-COMPTES ---
async function startServer() {
    sockets.init(
        sessionMiddleware,
        (userId) => onAirManager.getState(userId), 
        (userId) => db.getRecentEvents(userId, 50),
        (userId) => {
            const current = onAirManager.getState(userId);
            onAirManager.toggleState(userId, !current); // ⚡ Clic via WebSocket
        },
        (userId) => sessionManager.handleUserActive(userId),
        (userId) => sessionManager.handleUserInactive(userId, (id) => {
            // ⚡ Destruction propre au timeout
            onAirManager.toggleState(id, false);
            platformManager.destroyUserSession(id);
            userManager.clearContext(id);
        })
    );

    // On passe simplement l'objet généré par le DispatcherManager
    await platformManager.loadModules(app, dispatcherManager.getDispatchers(), (userId) => onAirManager.toggleState(userId, false));

    server.listen(config.PORT || 3000, () => console.log(`🚀 Focal SaaS OOP pleinement opérationnel.`));
}

startServer();
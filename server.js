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
const DispatcherManager = require('./core/DispatcherManager'); // ⚡ Nouvel import

const app = express();
const server = http.createServer(app);

// Instanciation des cœurs de l'application
const sockets = new SocketManager(server);
const platforms = new PlatformManager(config);
const userManager = new UserManager();
const sessionManager = new SessionManager();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Création du middleware depuis le manager
const sessionMiddleware = sessionManager.createMiddleware();
app.use(sessionMiddleware);

// --- INTERRUPTEUR DE FLUX ISOLÉ ---
function changeGlobalOnAirState(userId, online) {
    const success = platforms.toggleLiveStates(userId, online);
    
    if (online && !success) {
        userManager.setOnAirState(userId, false);
        sockets.broadcastOnAirState(userId, false);
        return;
    }

    userManager.setOnAirState(userId, online);
    sockets.broadcastOnAirState(userId, online);
}

// Instanciation du gestionnaire d'événements
const dispatcherManager = new DispatcherManager(sockets, userManager, changeGlobalOnAirState);

// --- ROUTAGE INJECTÉ AVEC ID ---
const routingContext = {
    getOnAirState: (userId) => userManager.getOnAirState(userId),
    changeGlobalOnAirState: changeGlobalOnAirState,
    platforms: platforms 
};

// ⚡ Instanciation OOP du RouterManager
const routerManager = new RouterManager(routingContext);
app.use('/', routerManager.getRouter());

// --- INITIALISATION MULTI-COMPTES ---
async function startServer() {
    sockets.init(
        sessionMiddleware,
        (userId) => userManager.getOnAirState(userId), 
        (userId) => db.getRecentEvents(userId, 50),
        (userId) => {
            const current = userManager.getOnAirState(userId);
            changeGlobalOnAirState(userId, !current);
        },
        (userId) => sessionManager.handleUserActive(userId),
        (userId) => sessionManager.handleUserInactive(userId, (id) => {
            changeGlobalOnAirState(id, false);
            platforms.destroyUserSession(id);
            userManager.clearContext(id);
        })
    );

    // ⚡ On passe simplement l'objet généré par le DispatcherManager
    await platforms.loadModules(app, dispatcherManager.getDispatchers(), (userId) => changeGlobalOnAirState(userId, false));

    server.listen(config.PORT || 3000, () => console.log(`🚀 Focal SaaS OOP pleinement opérationnel.`));
}

startServer();
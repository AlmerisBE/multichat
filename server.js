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

// --- ROUTAGE INJECTÉ AVEC ID ---
const routingContext = {
    getOnAirState: (userId) => userManager.getOnAirState(userId),
    changeGlobalOnAirState: changeGlobalOnAirState,
    platforms: platforms 
};
app.use('/', RouterManager(routingContext));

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
            // Callback exécuté à la fin des 10 minutes d'inactivité : Routine de destruction totale
            changeGlobalOnAirState(id, false);
            platforms.destroyUserSession(id);
            userManager.clearContext(id);
        })
    );

    // Les dispatchers ciblent désormais strictement le userId d'origine
    const dispatchers = {
        message: (userId, msg) => {
            sockets.broadcastMessage(userId, msg);
            if (msg.author && msg.platform) {
                userManager.updateViewers(userId, msg.platform, [msg.author]);
                const activeViewers = userManager.getActiveViewers(userId);
                sockets.broadcastMemberList(userId, { viewers: activeViewers, count: activeViewers.length });
            }
        },
        event: async (userId, event) => {
            await db.logStreamEvent(userId, event); 
            sockets.broadcastEvent(userId, event);

            if (event.type === 'live_online') {
                console.log(`[Main] Activation automatique On Air pour l'utilisateur ${userId}.`);
                changeGlobalOnAirState(userId, true);
            } else if (event.type === 'live_offline') {
                console.log(`[Main] Désactivation automatique On Air pour l'utilisateur ${userId}.`);
                changeGlobalOnAirState(userId, false);
            }
        },
        members: (userId, { platform, members }) => {
            userManager.updateViewers(userId, platform, members);
            const activeViewers = userManager.getActiveViewers(userId);
            sockets.broadcastMemberList(userId, { viewers: activeViewers, count: activeViewers.length });
        }
    };

    // On passe le relais au PlatformManager
    await platforms.loadModules(app, dispatchers, (userId) => changeGlobalOnAirState(userId, false));

    server.listen(config.PORT || 3000, () => console.log(`🚀 Focal SaaS OOP pleinement opérationnel.`));
}

startServer();
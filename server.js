require('dotenv').config();
const express = require('express');
const http = require('http');
const session = require('express-session');
const SQLiteStore = require('connect-sqlite3')(session);
const config = require('./config.json');
const db = require('./core/DatabaseManager');

const SocketManager = require('./core/SocketManager');
const PlatformManager = require('./core/PlatformManager');
const createRouter = require('./core/RouterManager');

const app = express();
const server = http.createServer(app);

const sockets = new SocketManager(server);
const platforms = new PlatformManager(config);

// 👤 GESTIONNAIRE DE CONTEXTES MULTI-UTILISATEURS
const userContexts = new Map();
const cleanupTimers = new Map();

function getUserContext(userId) {
    if (!userContexts.has(userId)) {
        userContexts.set(userId, {
            isOnAir: false,
            activeViewers: new Map() // Spectateurs isolés par streamer
        });
    }
    return userContexts.get(userId);
}

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const sessionMiddleware = session({
    store: new SQLiteStore({
        dir: './data',          // Le dossier où stocker
        db: 'sessions.db',      // Le nom du fichier de base de données des sessions
        concurrentDB: true      // Sécurité pour les accès simultanés
    }),
    secret: process.env.SESSION_SECRET || 'un_secret_tres_robuste_almeris',
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 24 * 60 * 60 * 1000 // Durée par défaut (écrasée dynamiquement au login)
    }
});
app.use(sessionMiddleware);

// --- INTERRUPTEUR DE FLUX ISOLÉ ---
function changeGlobalOnAirState(userId, online) {
    const success = platforms.toggleLiveStates(userId, online);
    const context = getUserContext(userId);
    
    if (online && !success) {
        context.isOnAir = false;
        sockets.broadcastOnAirState(userId, false);
        return;
    }

    context.isOnAir = online;
    sockets.broadcastOnAirState(userId, context.isOnAir);
}

// --- SPECTATEURS PAR STREAMER ---
function handleIncomingMemberList(userId, platform, members) {
    const context = getUserContext(userId);
    const now = Date.now();
    
    members.forEach(m => context.activeViewers.set(`${platform}-${m.toLowerCase()}`, { name: m, platform, lastSeen: now }));
    
    const list = Array.from(context.activeViewers.values());
    const count = list.filter(v => (now - v.lastSeen) <= 5 * 60 * 1000).length;
    sockets.broadcastMemberList(userId, { viewers: list, count });
}

// --- GESTION DU CYCLE DE VIE MÉMOIRE ---
function handleUserActive(userId) {
    if (cleanupTimers.has(userId)) {
        clearTimeout(cleanupTimers.get(userId));
        cleanupTimers.delete(userId);
        console.log(`[Main] 👤 Utilisateur ${userId} de retour. Annulation de la purge mémoire.`);
    }
}

function handleUserInactive(userId) {
    console.log(`[Main] 👻 Utilisateur ${userId} n'a plus aucun onglet ouvert. Lancement du timer de purge (10 min)...`);
    
    const timer = setTimeout(() => {
        console.log(`[Main] ⏳ Expiration de la période de grâce pour l'utilisateur ${userId}.`);
        // 1. On éteint son direct par sécurité s'il l'avait laissé allumé
        changeGlobalOnAirState(userId, false);
        
        // 2. On détruit physiquement ses instances
        platforms.destroyUserSession(userId);
        
        // 3. On libère son contexte serveur
        userContexts.delete(userId);
        cleanupTimers.delete(userId);
    }, 10 * 1000); // 10 secondes en millisecondes
    //}, 10 * 60 * 1000); // 10 minutes en millisecondes

    cleanupTimers.set(userId, timer);
}

// --- ROUTAGE INJECTÉ AVEC ID ---
const routingContext = {
    getOnAirState: (userId) => getUserContext(userId).isOnAir,
    changeGlobalOnAirState: changeGlobalOnAirState,
    platforms: platforms 
};
app.use('/', createRouter(routingContext));

// --- INITIALISATION MULTI-COMPTES ---
async function startServer() {
    sockets.init(
        sessionMiddleware,
        (userId) => getUserContext(userId).isOnAir, 
        (userId) => db.getRecentEvents(userId, 50),
        (userId) => {
            const current = getUserContext(userId).isOnAir;
            changeGlobalOnAirState(userId, !current);
        },
        handleUserActive,   // ⚡ Injection du callback d'activité
        handleUserInactive  // ⚡ Injection du callback d'inactivité
    );

    // Les dispatchers ciblent désormais strictement le userId d'origine
    const dispatchers = {
        message: (userId, msg) => {
            sockets.broadcastMessage(userId, msg);
            if (msg.author && msg.platform) handleIncomingMemberList(userId, msg.platform, [msg.author]);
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
        members: (userId, { platform, members }) => handleIncomingMemberList(userId, platform, members)
    };

    // On passe le relais au PlatformManager
    await platforms.loadModules(app, dispatchers, (userId) => changeGlobalOnAirState(userId, false));

    server.listen(config.PORT || 3000, () => console.log(`🚀 MultiChat SaaS OOP pleinement opérationnel.`));
}

startServer();
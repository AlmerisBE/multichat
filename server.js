require('dotenv').config();
const express = require('express');
const http = require('http');
const session = require('express-session');
const config = require('./config.json');
const db = require('./core/DatabaseManager');

// Import de nos composants spécialisés
const SocketManager = require('./core/SocketManager');
const PlatformManager = require('./core/PlatformManager');
const createRouter = require('./core/RouterManager'); // ⚡ Importation du gestionnaire de routes

const app = express();
const server = http.createServer(app);

// Services Spécialisés
const sockets = new SocketManager(server);
const platforms = new PlatformManager(config);

let isOnAir = false;

// Middlewares obligatoires de parsing de requêtes (Placés en amont du routeur)
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Configuration de la couche Session de l'application
app.use(session({
    secret: process.env.SESSION_SECRET || 'un_secret_tres_robuste_almeris',
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true, // 🔒 Protection contre le vol de session via JS (XSS)
        secure: process.env.NODE_ENV === 'production', // HTTPS obligatoire en prod
        sameSite: 'strict', // Protection contre les attaques CSRF
        maxAge: 24 * 60 * 60 * 1000 // Expire après 24 heures
    }
}));

// --- INTERRUPTEUR CENTRAL ---
function changeGlobalOnAirState(online) {
    const success = platforms.toggleLiveStates(online);
    
    // Si l'allumage ou le rollback interne a déterminé un échec
    if (online && !success) {
        isOnAir = false;
        sockets.broadcastOnAirState(false);
        return;
    }

    isOnAir = online;
    sockets.broadcastOnAirState(isOnAir);
}

// --- CONTEXTE ET SPECTATEURS (Logique RAM locale conservée) ---
const activeViewers = new Map();

function handleIncomingMemberList(platform, members) {
    const now = Date.now();
    members.forEach(m => activeViewers.set(`${platform}-${m.toLowerCase()}`, { name: m, platform, lastSeen: now }));
    
    // Nettoyage et diffusion
    const list = Array.from(activeViewers.values());
    const count = list.filter(v => (now - v.lastSeen) <= 5 * 60 * 1000).length;
    sockets.broadcastMemberList({ viewers: list, count });
}

// --- BRANCHEMENT DU ROUTEUR EXPERT ---
// On injecte les instances de services requises pour le routeur découplé
const routingContext = {
    getOnAirState: () => isOnAir,
    changeGlobalOnAirState: changeGlobalOnAirState,
    platforms: platforms // 🔌 Injection de l'instance pour lever l'anomalie de scope
};
app.use('/', createRouter(routingContext));

// --- INITIALISATION DES SERVICES ---
async function startServer() {
    // 1. Démarrer les interfaces de communication Web
    sockets.init(
        () => isOnAir,
        () => db.getRecentEvents(50),
        () => changeGlobalOnAirState(!isOnAir)
    );

    // 2. Définir le dictionnaire de dispatchers pour les modules de plateforme
    const dispatchers = {
        message: (msg) => {
            sockets.broadcastMessage(msg);
            if (msg.author && msg.platform) handleIncomingMemberList(msg.platform, [msg.author]);
        },
        event: async (event) => {
            // Note : Pour s'adapter totalement au multi-compte, 
            // il faudra passer ici l'ID de l'utilisateur concerné
            await db.logStreamEvent(1, event); 
            sockets.broadcastEvent(event);

            // ⚡ INTERCEPTION SYNC : Si Twitch EventSub annonce un changement de statut matériel
            if (event.type === 'live_online') {
                console.log("[Main] Activation automatique On Air suite à la détection EventSub.");
                changeGlobalOnAirState(true);
            } else if (event.type === 'live_offline') {
                console.log("[Main] Désactivation automatique On Air suite à la détection EventSub.");
                changeGlobalOnAirState(false);
            }
        },
        members: ({ platform, members }) => handleIncomingMemberList(platform, members)
    };

    // 3. Charger et lier les plateformes en passant 'app' en premier argument
    await platforms.loadModules(app, dispatchers, () => changeGlobalOnAirState(false));

    server.listen(config.PORT || 3000, () => console.log(`🚀 MultiChat OOP pleinement opérationnel.`));
}

startServer();
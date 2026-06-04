require('dotenv').config();
const express = require('express');
const http = require('http');
const path = require('path');
const config = require('./config.json');
const db = require('./core/DatabaseManager');

// Import de nos nouveaux composants spécialisés
const SocketManager = require('./core/SocketManager');
const PlatformManager = require('./core/PlatformManager');

const app = express();
const server = http.createServer(app);

// Services Spécialisés
const sockets = new SocketManager(server);
const platforms = new PlatformManager(config);

let isOnAir = false;

// Middlewares et Routage
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());
['chat', 'users', 'activity'].forEach(p => app.get(`/${p}`, (req, res) => res.sendFile(path.join(__dirname, `public/${p}.html`))));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public/index.html')));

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
const INACTIVITY_THRESHOLD = 20 * 60 * 1000;

function handleIncomingMemberList(platform, members) {
    const now = Date.now();
    members.forEach(m => activeViewers.set(`${platform}-${m.toLowerCase()}`, { name: m, platform, lastSeen: now }));
    
    // Nettoyage et diffusion
    const list = Array.from(activeViewers.values());
    const count = list.filter(v => (now - v.lastSeen) <= 5 * 60 * 1000).length;
    sockets.broadcastMemberList({ viewers: list, count });
}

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
            await db.logStreamEvent(event);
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

    // 4. API Endpoints restants
    app.post('/api/onair/toggle', (req, res) => { changeGlobalOnAirState(!isOnAir); res.json({ success: true, isOnAir }); });

    server.listen(config.PORT || 3000, () => console.log(`🚀 MultiChat OOP pleinement opérationnel.`));
}

startServer();
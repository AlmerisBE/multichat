require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const config = require('./config.json');
const db = require('./core/database');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// --- CONFIGURATION DU SERVEUR ---
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json()); // Globalisé pour toutes les routes API

// --- ÉTAT ET INFRASTRUCTURE DYNAMIQUE ---
const dependentModules = [];
let isOnAir = false;

const activeViewers = new Map(); 
const INACTIVITY_THRESHOLD = 20 * 60 * 1000; // Expiration après 20 min d'inaction
const FIVE_MINUTES = 5 * 60 * 1000;

// --- LOGIQUE DE ROUTAGE STATIQUE ---
const htmlPages = ['chat', 'users', 'activity'];
htmlPages.forEach(page => {
    app.get(`/${page}`, (req, res) => res.sendFile(path.join(__dirname, `public/${page}.html`)));
});
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public/index.html')));

// --- DISPATCHERS DE FLUX DÉCOUPLÉS ---
function dispatchMessage(msg) {
    io.emit('chat-message', msg);
    if (msg.author && msg.platform) {
        dispatchMemberList(msg.platform, [msg.author]);
    }
}

async function dispatchStreamEvent(event) {
    try {
        await db.logStreamEvent(event);
        io.emit('new-stream-event', event);
    } catch (err) {
        console.error("[Server] Échec de l'enregistrement de l'événement :", err.message);
    }
}

function dispatchMemberList(platform, members) {
    const now = Date.now();
    members.forEach(member => {
        const key = `${platform}-${member.toLowerCase()}`;
        activeViewers.set(key, {
            name: member, // Maintien de la casse d'origine
            platform,
            lastSeen: now
        });
    });
    broadcastCleanMemberList();
}

function broadcastCleanMemberList() {
    const now = Date.now();
    const combinedList = Array.from(activeViewers.values());
    const activeRecentCount = combinedList.filter(viewer => (now - viewer.lastSeen) <= FIVE_MINUTES).length;
    
    io.emit('member-list-update', {
        viewers: combinedList,
        count: activeRecentCount
    });
}

// Nettoyeur de fantômes en tâche de fond
setInterval(() => {
    const now = Date.now();
    let hasChanges = false;

    for (const [key, viewer] of activeViewers.entries()) {
        if (now - viewer.lastSeen > INACTIVITY_THRESHOLD) {
            activeViewers.delete(key);
            hasChanges = true;
        }
    }
    if (hasChanges) broadcastCleanMemberList();
}, 60000);

// --- CENTRALISATION DE L'INTERRUPTEUR "ON AIR" AVEC SÉCURITÉ ROLLBACK ---
function changeGlobalOnAirState(online) {
    if (isOnAir === online) return true; // Rien à faire, opération validée

    // Cas 1 : Extinction demandée -> Opération simple, on coupe tout sans condition
    if (!online) {
        isOnAir = false;
        console.log(`\n📢 [MultiChat] Interrupteur général : ⚫ HORS LIGNE`);
        io.emit('onair-status-update', { isOnAir: false });

        dependentModules.forEach(({ name, instance }) => {
            try { if (instance.onAirSleep) instance.onAirSleep(); } catch (e) {}
        });
        return true;
    }

    // Cas 2 : Allumage demandé -> Validation stricte de la chaîne de dépendances
    console.log(`\n📢 [MultiChat] Tentative d'allumage général...`);
    let allModulesActivatedSuccessfully = true;
    const activatedModulesThisSession = [];

    for (const { name, instance, platformConfig } of dependentModules) {
        try {
            if (instance.onAirWakeUp) {
                console.log(`[Main] Tentative de réveil du module : ${name.toUpperCase()}`);
                
                // Le module doit impérativement renvoyer true pour valider son réveil
                const success = instance.onAirWakeUp(platformConfig);
                
                if (success === false) {
                    console.error(`[Main] ⚠️ Le module ${name.toUpperCase()} a refusé de s'activer.`);
                    allModulesActivatedSuccessfully = false;
                    break; // On stoppe immédiatement la chaîne
                }
                
                // Mémorisation pour le rollback si le module suivant plante
                activatedModulesThisSession.push(instance);
            }
        } catch (err) {
            console.error(`[Main] 💥 Échec critique lors du réveil de ${name.toUpperCase()} :`, err.message);
            allModulesActivatedSuccessfully = false;
            break;
        }
    }

    // 🛡️ APPLICATION DE LA SÉCURITÉ (ROLLBACK)
    if (!allModulesActivatedSuccessfully) {
        console.error(`❌ [Main] Échec d'allumage global. Lancement de la procédure de repli (Rollback)...`);
        
        // On rendort immédiatement les quelques modules qui s'étaient déjà éveillés
        activatedModulesThisSession.forEach(instance => {
            try { if (instance.onAirSleep) instance.onAirSleep(); } catch (e) {}
        });

        // On force le statut à false et on synchronise les boutons clients pour qu'ils repassent en VEILLE
        isOnAir = false;
        io.emit('onair-status-update', { isOnAir: false });
        return false;
    }

    // 🎉 Succès total, on valide l'état actif sur l'interface
    isOnAir = true;
    io.emit('onair-status-update', { isOnAir: true });
    console.log(`📢 [MultiChat] Interrupteur général validé : 🔴 EN DIRECT`);
    return true;
}

// --- PROTOCOLE TEMPS RÉEL (SOCKET.IO) ---
io.on('connection', async (socket) => {
    // Synchronisation immédiate de l'état On Air au chargement de la page
    socket.emit('onair-status-update', { isOnAir });
    
    // 1. Envoi sécurisé de l'historique d'activité
    try {
        const history = await db.getRecentEvents(50);
        socket.emit('activity-history', history);
    } catch (err) {
        console.error("[Server] Impossible d'envoyer l'historique d'activité :", err.message);
    }

    // 2. Envoi initial calibré de la liste des spectateurs actifs (Filtré à 5 min)
    const now = Date.now();
    const combinedList = Array.from(activeViewers.values());
    const activeRecentCount = combinedList.filter(viewer => (now - viewer.lastSeen) <= FIVE_MINUTES).length;
    
    socket.emit('member-list-update', {
        viewers: combinedList,
        count: activeRecentCount
    });

    // 3. Écoute du déclenchement manuel en temps réel (via WebSocket plutôt qu'API REST si l'on veut)
    socket.on('toggle-onair-force', () => {
        changeGlobalOnAirState(!isOnAir);
    });
});

// --- CHARGEMENT DYNAMIQUE DES MODULES ---
async function bootModules() {
    for (const platformName of Object.keys(config.platforms)) {
        const platformConfig = config.platforms[platformName];
        if (!platformConfig.enabled) continue;

        try {
            const modulePlatform = require(`./platforms/${platformName}`);
            const hasTokens = modulePlatform.init ? await modulePlatform.init(platformConfig) : true;

            if (modulePlatform.router) {
                app.use(`/auth/${platformName}`, modulePlatform.router);
            }

            if (platformConfig.dependsOnAir) {
                dependentModules.push({
                    name: platformName,
                    instance: modulePlatform,
                    platformConfig
                });
            }

            if (platformConfig.useOAuth && !hasTokens) {
                console.log(`[${platformName.toUpperCase()}] OAuth requis. URL de connexion disponible.`);
            } else {
                modulePlatform.connect(
                    platformConfig, 
                    dispatchMessage, 
                    dispatchMemberList, 
                    dispatchStreamEvent,
                    changeGlobalOnAirState 
                );
            }
        } catch (err) {
            console.error(`[Main] Erreur lors du chargement du module ${platformName}:`, err.message);
        }
    }
}

bootModules();

// --- ENDPOINTS DE L'API REST ---
app.post('/api/send', (req, res) => {
    const { platform, text } = req.body;
    try {
        const modulePlatform = require(`./platforms/${platform}`);
        modulePlatform.sendMessage(text);
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.get('/api/onair/status', (req, res) => {
    res.json({ isOnAir });
});

app.post('/api/onair/toggle', (req, res) => {
    changeGlobalOnAirState(!isOnAir);
    res.json({ success: true, isOnAir });
});

// --- ALLUMAGE ---
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`\n🚀 SERVEUR MULTICHAT OPÉRATIONNEL`);
    console.log(`👉 Mode standard : http://localhost:${PORT}`);
    console.log(`🎥 Mode OBS docks : http://localhost:${PORT}/chat?obs=true\n`);
});
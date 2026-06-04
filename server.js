require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const config = require('./config.json');
const path = require('path');
const db = require('./core/database');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Tableau pour mémoriser les modules dépendants du On Air
const dependentModules = [];

app.use(express.static('public'));

// --- LOGIQUE DE ROUTAGE ---
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public/index.html'));
});

app.get('/chat', (req, res) => {
    res.sendFile(path.join(__dirname, 'public/chat.html'));
});

app.get('/users', (req, res) => {
    res.sendFile(path.join(__dirname, 'public/users.html'));
});

app.get('/activity', (req, res) => {
    res.sendFile(path.join(__dirname, 'public/activity.html'));
});

// --- DISPATCHERS DE FLUX ---
function dispatchMessage(msg) {
    io.emit('chat-message', msg);
    
    // 💡 OPTIMISATION : Si l'auteur envoie un message dans le chat, 
    // on met instantanément à jour son état de présence dans la liste !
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

// ==========================================================================
// ⏱️ GESTION DU HEATBEAT / SPECTATEURS ACTIFS (Version RAM ultra-rapide)
// ==========================================================================
const activeViewers = new Map(); 
const INACTIVITY_THRESHOLD = 20 * 60 * 1000; // Un spectateur expire après 20 min d'inaction

function dispatchMemberList(platform, members) {
    const now = Date.now();

    members.forEach(member => {
        // Clé unique insensible à la casse pour tuer définitivement les doublons de casse
        const key = `${platform}-${member.toLowerCase()}`;
        
        activeViewers.set(key, {
            name: member, // Conservation de la casse d'origine
            platform: platform,
            lastSeen: now // Enregistrement du timestamp actuel
        });
    });

    broadcastCleanMemberList();
}

/**
 * Filtre, compte les actifs des 5 dernières minutes et envoie la liste
 */
function broadcastCleanMemberList() {
    const now = Date.now();
    const combinedList = Array.from(activeViewers.values());
    
    // Calcul du nombre d'utilisateurs actifs depuis moins de 5 minutes
    const FIVE_MINUTES = 5 * 60 * 1000;
    const activeRecentCount = combinedList.filter(viewer => (now - viewer.lastSeen) <= FIVE_MINUTES).length;
    
    io.emit('member-list-update', {
        viewers: combinedList,
        count: activeRecentCount // On envoie le décompte ciblé sur 5 min au lieu du total global
    });
}

// Nettoyeur automatique de fantômes en tâche de fond (s'exécute toutes les minutes)
setInterval(() => {
    const now = Date.now();
    let hasChanges = false;

    for (const [key, viewer] of activeViewers.entries()) {
        if (now - viewer.lastSeen > INACTIVITY_THRESHOLD) {
            activeViewers.delete(key);
            hasChanges = true;
        }
    }

    // On ne bombarde le réseau que s'il y a eu des expulsions réelles
    if (hasChanges) {
        broadcastCleanMemberList();
    }
}, 60000);

// --- PROTOCOLE SOCKET.IO CLIENTS ---
io.on('connection', async (socket) => {
    // 1. Envoi de l'historique d'activité
    try {
        const history = await db.getRecentEvents(50);
        socket.emit('activity-history', history);
    } catch (err) {
        console.error("[Server] Impossible d'envoyer l'historique d'activité :", err.message);
    }

    // 2. Envoi immédiat de la liste actuelle des spectateurs pour éviter l'écran vide au chargement
    const combinedList = Array.from(activeViewers.values());
    socket.emit('member-list-update', {
        viewers: combinedList,
        count: combinedList.length
    });
});

// Fonction centrale de redistribution (Agnostique)
function changeGlobalOnAirState(online) {
    console.log(`\n📢 [MultiChat] Interrupteur général : ${online ? '🔴 EN DIRECT' : '⚫ HORS LIGNE'}`);
    
    // On boucle sur tous les modules dépendants enregistrés dynamiquement au boot
    dependentModules.forEach(({ name, instance, platformConfig }) => {
        try {
            if (online && instance.onAirWakeUp) {
                console.log(`[Main] Réveil du module dépendant : ${name.toUpperCase()}`);
                instance.onAirWakeUp(platformConfig);
            } else if (!online && instance.onAirSleep) {
                console.log(`[Main] Mise en sommeil du module dépendant : ${name.toUpperCase()}`);
                instance.onAirSleep();
            }
        } catch (err) {
            console.error(`[Main] Erreur lors de la notification On Air du module ${name} :`, err.message);
        }
    });
}

// Modifiez la fonction d'initialisation pour enregistrer la dépendance et passer le callback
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

            // 🛠️ ARCHITECTURE DYNAMIQUE : 
            // Si le module dépend du On Air, on l'enregistre pour plus tard
            if (platformConfig.dependsOnAir) {
                dependentModules.push({
                    name: platformName,
                    instance: modulePlatform,
                    platformConfig: platformConfig
                });
            }

            if (platformConfig.useOAuth && !hasTokens) {
                console.log(`[${platformName.toUpperCase()}] OAuth requis. URL de connexion disponible.`);
            } else {
                // On passe le callback global de changement d'état "changeGlobalOnAirState" à CHAQUE module connecté.
                // Libre à eux de l'appeler s'ils ont "providesOnAir: true".
                modulePlatform.connect(
                    platformConfig, 
                    dispatchMessage, 
                    dispatchMemberList, 
                    dispatchStreamEvent,
                    changeGlobalOnAirState 
                );
            }
            
        } catch (err) {
            console.error(`[Main] Erreur module ${platformName}:`, err.message);
        }
    }
}

bootModules();

// --- API ENVOI DE MESSAGES ---
app.post('/api/send', express.json(), (req, res) => {
    const { platform, text } = req.body;
    try {
        const modulePlatform = require(`./platforms/${platform}`);
        modulePlatform.sendMessage(text);
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

const PORT = 3000;
server.listen(PORT, () => {
    console.log(`🚀 Serveur MultiChat prêt pour l'évolution OAuth sur port ${PORT}`);
});
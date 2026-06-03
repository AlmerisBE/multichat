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

app.use(express.static('public'));

// 1. La racine '/' sert désormais le panneau d'accueil (le futur index.html)
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public/index.html'));
});

// 2. Le chat en direct est déplacé sur la route '/chat'
app.get('/chat', (req, res) => {
    res.sendFile(path.join(__dirname, 'public/chat.html'));
});

// 3. La route des spectateurs reste inchangée
app.get('/users', (req, res) => {
    res.sendFile(path.join(__dirname, 'public/users.html'));
});

app.get('/activity', (req, res) => {
    res.sendFile(path.join(__dirname, 'public/activity.html'));
});

function dispatchMessage(msg) {
    io.emit('chat-message', msg);
}

io.on('connection', async (socket) => {
    // Dès qu'une interface d'activité se connecte, on lui envoie l'historique récent de la BDD
    try {
        const history = await db.getRecentEvents(50);
        socket.emit('activity-history', history);
    } catch (err) {
        console.error("[Server] Impossible d'envoyer l'historique d'activité :", err.message);
    }
});

async function dispatchStreamEvent(event) {
    // Format attendu de l'event : { platform, type, username, detail_text, timestamp }
    try {
        // 1. Sauvegarde dans le fichier SQLite sur le NAS
        await db.logStreamEvent(event);
        // 2. Envoi immédiat en temps réel à toutes les pages Web et panneaux OBS ouverts
        io.emit('new-stream-event', event);
    } catch (err) {
        console.error("[Server] Échec de l'enregistrement de l'événement :", err.message);
    }
}

// Stockage en mémoire des spectateurs actifs
const activeViewers = {
    twitch: new Set(),
    youtube: new Set()
};

function dispatchMemberList(platform, members) {
    // On ajoute les nouveaux membres détectés au Set de la plateforme
    members.forEach(member => activeViewers[platform].add(member));

    // On prépare un tableau combiné propre pour le front-end
    const combinedList = [
        ...Array.from(activeViewers.twitch).map(name => ({ name, platform: 'twitch' })),
        ...Array.from(activeViewers.youtube).map(name => ({ name, platform: 'youtube' }))
    ];

    // On émet la liste mise à jour et le décompte à tous les clients connectés
    io.emit('member-list-update', {
        viewers: combinedList,
        count: combinedList.length
    });
}

// Route pour forcer la ré-authentification Twitch avec les nouveaux Scopes
app.get('/auth/twitch/force', async (req, res) => {
    try {
        const sqlite3 = require('sqlite3').verbose();
        const path = require('path');
        const dbPath = path.join(__dirname, 'data/multichat.db');
        const db = new sqlite3.Database(dbPath);

        // 1. On supprime l'ancien jeton obsolète de la BDD
        db.run(`DELETE FROM oauth_tokens WHERE platform = 'twitch'`, async (err) => {
            if (err) {
                return res.status(500).send("Erreur lors du nettoyage de la BDD : " + err.message);
            }

            // 2. On récupère dynamiquement le module Twitch pour générer l'URL toute neuve
            const twitchModule = require('./platforms/twitch');
            // On s'assure que le module charge l'environnement (Client ID, etc.)
            await twitchModule.init(config.platforms.twitch); 
            
            const newAuthUrl = twitchModule.getAuthUrl();

            if (newAuthUrl) {
                // 3. On redirige automatiquement votre navigateur vers Twitch !
                console.log("[Main] Redirection forcée vers Twitch OAuth demandée via le Web.");
                res.redirect(newAuthUrl);
            } else {
                res.status(500).send("Impossible de générer l'URL Twitch. Vérifiez votre fichier .env");
            }
        });
    } catch (e) {
        res.status(500).send("Erreur système : " + e.message);
    }
});

// --- INITIALISATION DES MODULES ---
// On utilise une fonction asynchrone pour gérer proprement la base de données
async function bootModules() {
    for (const platformName of Object.keys(config.platforms)) {
        const platformConfig = config.platforms[platformName];
        if (!platformConfig.enabled) continue;

        try {
            const modulePlatform = require(`./platforms/${platformName}`);
            
            // On ajoute le 'await' ici car init() va lire le fichier SQLite
            const hasTokens = modulePlatform.init ? await modulePlatform.init(platformConfig) : true;

            if (platformConfig.useOAuth && !hasTokens) {
                const authUrl = modulePlatform.getAuthUrl();
                console.log(`[${platformName.toUpperCase()}] OAuth requis. URL de connexion générée.`);
                console.log(authUrl);
                
                app.get(`/auth/${platformName}/callback`, async (req, res) => {
                    const code = req.query.code;
                    const success = await modulePlatform.handleCallback(code);
                    if (success) {
                        res.send("Authentification réussie ! Vous pouvez fermer cette fenêtre.");
                        modulePlatform.connect(platformConfig, dispatchMessage, dispatchMemberList, dispatchStreamEvent);
                    } else {
                        res.status(400).send("Échec de l'authentification.");
                    }
                });
            } else {
                modulePlatform.connect(platformConfig, dispatchMessage, dispatchMemberList, dispatchStreamEvent);
            }
            
        } catch (err) {
            console.error(`[Main] Erreur module ${platformName}:`, err.message);
        }
    }
}

// Lancement du chargement
bootModules();

// Route d'envoi de message (Futur : Votre interface web appellera cette route pour envoyer un message)
app.post('/api/send', express.json(), (req, res) => {
    const { platform, text } = req.body;
    try {
        const modulePlatform = require(`./platforms/${platform}`);
        modulePlatform.sendMessage(text); // Méthode à implémenter plus tard
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

const PORT = 3000;
server.listen(PORT, () => {
    console.log(`🚀 Serveur MultiChat prêt pour l'évolution OAuth sur port ${PORT}`);
});
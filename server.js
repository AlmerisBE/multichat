require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const config = require('./config.json');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static('public'));

function dispatchMessage(msg) {
    io.emit('new-message', msg);
}

// Nouvelle fonction commune pour envoyer la liste des membres à l'interface client
function dispatchMemberList(platform, members) {
    io.emit('member-list-update', { platform, members });
}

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
                console.log(authUrl); // <-- LIGNE TEMPORAIRE
                
                app.get(`/auth/${platformName}/callback`, async (req, res) => {
                    const code = req.query.code;
                    const success = await modulePlatform.handleCallback(code);
                    if (success) {
                        res.send("Authentification réussie ! Vous pouvez fermer cette fenêtre.");
                        modulePlatform.connect(platformConfig, dispatchMessage, dispatchMemberList);
                    } else {
                        res.status(400).send("Échec de l'authentification.");
                    }
                });
            } else {
                modulePlatform.connect(platformConfig, dispatchMessage, dispatchMemberList);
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
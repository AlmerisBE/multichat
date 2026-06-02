require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const config = require('./config.json');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static('public'));

// --- FONCTION CENTRALE DE TRAITEMENT ---
// C'est elle que les modules appelleront quand un message arrive
function dispatchMessage(msg) {
    console.log(`[${msg.platform.toUpperCase()}] ${msg.author}: ${msg.text}`);
    // Envoi immédiat à l'interface Web via Socket.io
    io.emit('chat-message', msg);
}

// --- INITIALISATION DYNAMIQUE DES MODULES ---
Object.keys(config.platforms).forEach(platformName => {
    const platformConfig = config.platforms[platformName];

    if (platformConfig.enabled) {
        try {
            // Chargement dynamique du fichier (twitch.js ou youtube.js)
            const modulePlatform = require(`./platforms/${platformName}`);
            
            // Lancement de la connexion en lui passant sa config et la fonction de callback
            modulePlatform.connect(platformConfig, dispatchMessage);
            
        } catch (err) {
            console.error(`[Main] Impossible de charger le module ${platformName}:`, err.message);
        }
    } else {
        console.log(`[Main] Module ${platformName} désactivé dans la configuration.`);
    }
});

const PORT = 3000;
server.listen(PORT, () => {
    console.log(`🚀 Serveur MultiChat modulaire sur http://localhost:${PORT}`);
});
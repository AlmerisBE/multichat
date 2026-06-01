const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const tmi = require('tmi.js');

// 1. Initialisation du serveur Web (Express)
const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = 3000;

// Servir les fichiers statiques (notre future page HTML)
app.use(express.static('public'));

// 2. Connexion à Twitch (Écouteur public, pas besoin de token pour l'instant)
const twitchClient = new tmi.Client({
    channels: [ 'almeris' ] // Remplacez par votre nom de chaîne exact
});
twitchClient.connect().catch(console.error);

// Dès qu'un message arrive sur Twitch...
twitchClient.on('message', (channel, tags, message, self) => {
    if (self) return;

    // On crée un objet standardisé
    const chatMessage = {
        platform: 'twitch',
        user: tags['display-name'] || tags.username,
        text: message,
        color: tags.color || '#FFFFFF'
    };

    console.log(`[Twitch] ${chatMessage.user}: ${chatMessage.text}`);

    // ...et on l'envoie en temps réel à TOUTES les pages web connectées
    io.emit('new-message', chatMessage);
});

// 3. Gestion des connexions des clients (OBS / Navigateur)
io.on('connection', (socket) => {
    console.log('Un client (OBS ou Navigateur) s\'est connecté au flux.');
});

// Démarrage du serveur
server.listen(PORT, () => {
    console.log(`Serveur multi-chat démarré sur http://localhost:${PORT}`);
});
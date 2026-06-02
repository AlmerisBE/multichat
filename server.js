const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const tmi = require('tmi.js');
require('dotenv').config(); // Charge la clé du fichier .env

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = 3000;

app.use(express.static('public'));

// ==========================================
// 1. CONFIGURATION & ÉCOUTE TWITCH
// ==========================================
const twitchClient = new tmi.Client({
    channels: [ 'Almeris' ]
});
twitchClient.connect().catch(console.error);

twitchClient.on('message', (channel, tags, message, self) => {
    if (self) return;
    const chatMessage = {
        platform: 'twitch',
        user: tags['display-name'] || tags.username,
        text: message,
        color: tags.color || '#9146FF'
    };
    io.emit('new-message', chatMessage);
});

// ==========================================
// 2. CONFIGURATION & POLLING YOUTUBE
// ==========================================
const YOUTUBE_API_KEY = process.env.YOUTUBE_API_KEY;
let youtubeChatId = null;
let nextPageToken = null;

// Remplacer par l'ID de votre chaîne YouTube (trouvable dans les paramètres avancés de votre chaîne)
const YOUTUBE_CHANNEL_ID = process.env.YOUTUBE_CHANNEL_ID; 

// Fonction pour récupérer l'ID du chat en direct de votre live actuel
async function getActiveLiveChatId() {
    try {
        const response = await fetch(`https://www.googleapis.com/youtube/v3/liveBroadcasts?part=snippet&broadcastStatus=active&key=${YOUTUBE_API_KEY}`);
        const data = await response.json();
        
        if (data.items && data.items.length > 0) {
            youtubeChatId = data.items[0].snippet.liveChatId;
            console.log(`[YouTube] Chat ID trouvé : ${youtubeChatId}`);
            // On lance la boucle de récupération des messages
            pollYouTubeChat();
        } else {
            console.log("[YouTube] Aucun live actif détecté. Nouvelle tentative dans 30s...");
            setTimeout(getActiveLiveChatId, 30000); // Réessaye toutes les 30 secondes si vous n'êtes pas en live
        }
    } catch (error) {
        console.error("[YouTube] Erreur lors de la récupération du Chat ID:", error);
    }
}

// Fonction qui tourne en boucle pour chercher les messages
async function pollYouTubeChat() {
    if (!youtubeChatId) return;

    let url = `https://www.googleapis.com/youtube/v3/liveChat/messages?liveChatId=${youtubeChatId}&part=authorDetails,snippet&key=${YOUTUBE_API_KEY}`;
    if (nextPageToken) {
        url += `&pageToken=${nextPageToken}`;
    }

    try {
        const response = await fetch(url);
        const data = await response.json();

        if (data.items) {
            nextPageToken = data.nextPageToken;

            data.items.forEach(item => {
                // Pour éviter d'afficher les vieux messages au démarrage
                const chatMessage = {
                    platform: 'youtube',
                    user: item.authorDetails.displayName,
                    text: item.snippet.displayMessage,
                    color: '#FF0000' // Rouge YouTube par défaut
                };
                
                console.log(`[YouTube] ${chatMessage.user}: ${chatMessage.text}`);
                io.emit('new-message', chatMessage);
            });
        }

        // YouTube indique lui-même dans la réponse le temps d'attente optimal (souvent entre 2 and 5 secondes)
        const delay = data.pollingIntervalMillis || 4000;
        setTimeout(pollYouTubeChat, delay);

    } catch (error) {
        console.error("[YouTube] Erreur lors du polling des messages:", error);
        setTimeout(pollYouTubeChat, 5000); // Réessaye après 5s en cas d'erreur
    }
}

// Au démarrage du serveur, on cherche si un live YouTube est actif
getActiveLiveChatId();

// ==========================================
// 3. GESTION DES SESSIONS & DÉMARRAGE
// ==========================================
io.on('connection', (socket) => {
    console.log('Un client s\'est connecté au flux unifié.');
});

server.listen(PORT, () => {
    console.log(`Serveur multi-chat unifié sur http://localhost:${PORT}`);
});
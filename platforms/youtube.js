const { google } = require('googleapis');
const axios = require('axios'); // Conservé pour le polling du chat si nécessaire
const db = require('../core/database');

let scanIntervalId = null;
let liveCheckIntervalId = null;
let lastPageToken = null;
let lastMessageTimestamp = 0;

// Variables mémorisées au démarrage pour exécution différée
let cachedOnMessage = null;
let cachedOnMemberListUpdate = null;

// Instance globale du client OAuth2 de Google
let oauth2Client = null;

/**
 * Initialise le client OAuth2 avec les clés du fichier .env
 * @returns {boolean} true si des tokens validés existent déjà, false sinon
 */
// Modifiez la signature pour accepter async
async function init(platformConfig) {
    const clientId = process.env.YOUTUBE_CLIENT_ID;
    const clientSecret = process.env.YOUTUBE_CLIENT_SECRET;
    const redirectUri = 'https://multichat.home.almeris.net/auth/youtube/callback';

    if (!clientId || !clientSecret) {
        console.error("[YouTube] Erreur : YOUTUBE_CLIENT_ID ou SECRET manquant");
        return false;
    }

    oauth2Client = new google.auth.OAuth2(clientId, clientSecret, redirectUri);

    try {
        // On cherche si des jetons existent en base de données
        const savedTokens = await db.getTokens('youtube');
        if (savedTokens) {
            oauth2Client.setCredentials(savedTokens);
            console.log("[YouTube] Jetons OAuth persistants chargés depuis la base de données.");
            return true; // Évite de demander une reconnexion !
        }
    } catch (e) {
        console.error("[YouTube] Erreur lors du chargement des jetons BDD :", e.message);
    }

    return false;
}

/**
 * Génère l'URL d'authentification Google unique pour l'utilisateur
 */
function getAuthUrl() {
    if (!oauth2Client) return null;

    return oauth2Client.generateAuthUrl({
        access_type: 'offline', // Crucial : permet d'obtenir un 'refresh_token' pour ne jamais se déconnecter
        prompt: 'consent',       // Force Google à renvoyer le refresh_token à chaque reconnexion
        scope: [
            'https://www.googleapis.com/auth/youtube.readonly',
            'https://www.googleapis.com/auth/youtube.force-ssl' // Utile pour vos futures réponses de chat
        ]
    });
}

/**
 * Échange le code temporaire de Google contre des Tokens d'accès longue durée
 */
async function handleCallback(code) {
    try {
        const { tokens } = await oauth2Client.getToken(code);
        oauth2Client.setCredentials(tokens);

        // Sauvegarde physique dans le fichier SQLite du NAS
        await db.saveTokens('youtube', tokens);
        console.log("[YouTube] Authentification OAuth réussie et jetons sauvegardés en BDD !");

        return true;
    } catch (error) {
        console.error("[YouTube] Erreur lors de l'échange du code OAuth :", error.message);
        return false;
    }
}

function connect(config, onMessage, onMemberListUpdate, onStreamEvent, onAirCallback) {
    console.log(`[YouTube] Module chargé. En attente du signal On Air.`);
    
    // On met simplement de côté les émetteurs pour le jour où le live démarre
    cachedOnMessage = onMessage;
    cachedOnMemberListUpdate = onMemberListUpdate;
}

/**
 * 🔴 Appelé automatiquement par server.js quand la charte passe On Air
 */
function onAirWakeUp(platformConfig) {
    console.log("[YouTube] Réveil ! Lancement de la détection du direct...");
    checkLiveStatus(platformConfig.channelId, cachedOnMessage, cachedOnMemberListUpdate);
}

/**
 * ⚫ Appelé automatiquement par server.js à la fin du stream
 */
function onAirSleep() {
    console.log("[YouTube] Sommeil ! Arrêt des requêtes et du polling du tchat.");
    disconnect(); // Appelle votre fonction existante qui Clear les intervals/timeouts
}

/**
 * Vérifie le statut du live en utilisant les privilèges du compte connecté
 */
async function checkLiveStatus(channelId, onMessage, onMemberListUpdate) {
    if (scanIntervalId) return; // Si le chat tourne déjà, pas besoin de chercher

    try {
        console.log("[YouTube] Recherche d'un direct actif via l'API OAuth...");
        const youtube = google.youtube({ version: 'v3', auth: oauth2Client });

        // On cherche les diffusions en cours appartenant au compte connecté
        const response = await youtube.liveBroadcasts.list({
            part: 'id,snippet',
            broadcastStatus: 'active',
            broadcastType: 'all'
        });

        if (response.data.items && response.data.items.length > 0) {
            const broadcast = response.data.items[0];
            const videoId = broadcast.id;
            console.log(`[YouTube] Live détecté en direct ! (ID: ${videoId})`);

            // Récupération de l'ID du chat en direct
            const videoResponse = await youtube.videos.list({
                part: 'liveStreamingDetails',
                id: videoId
            });

            const liveDetails = videoResponse.data.items[0]?.liveStreamingDetails;
            const liveChatId = liveDetails?.activeLiveChatId;

            if (liveChatId) {
                console.log(`[YouTube] Connexion au Live Chat validée (ID: ${liveChatId})`);
                startChatPolling(liveChatId, youtube, onMessage, onMemberListUpdate);
            } else {
                console.log("[YouTube] Le chat en direct n'est pas encore disponible sur ce live.");
            }
        } else {
            console.log("[YouTube] Aucun live actif détecté (Vérification OAuth OK).");
        }
    } catch (error) {
        console.error("[YouTube] Erreur lors du check de live OAuth :", error.message);
    }
}

/**
 * Récupération des messages en boucle
 */
function startChatPolling(liveChatId, youtubeInstance, onMessage, onMemberListUpdate) {
    lastMessageTimestamp = Date.now();
    lastPageToken = null;

    const fetchMessages = async () => {
        try {
            const params = {
                liveChatId: liveChatId,
                part: 'snippet,authorDetails',
                maxResults: 200
            };
            if (lastPageToken) params.pageToken = lastPageToken;

            const response = await youtubeInstance.liveChatMessages.list(params);
            const data = response.data;
            lastPageToken = data.nextPageToken;

            if (data.items && data.items.length > 0) {
                const currentMembers = [];

                data.items.forEach(item => {
                    const messageTime = new Date(item.snippet.publishedAt).getTime();
                    
                    // Anticipation /users : On accumule les auteurs vus pour la liste des membres
                    if (!currentMembers.includes(item.authorDetails.displayName)) {
                        currentMembers.push(item.authorDetails.displayName);
                    }

                    if (messageTime > lastMessageTimestamp) {
                        onMessage({
                            platform: 'youtube',
                            author: item.authorDetails.displayName,
                            text: item.snippet.displayMessage,
                            color: item.authorDetails.isChatOwner ? '#FF0000' : '#FF4500',
                            timestamp: messageTime
                        });
                    }
                });

                // Anticipation /users : Envoi de la liste des membres présents à l'application
                if (onMemberListUpdate) onMemberListUpdate('youtube', currentMembers);

                const latestItem = data.items[data.items.length - 1];
                lastMessageTimestamp = new Date(latestItem.snippet.publishedAt).getTime();
            }

            // Respect du délai demandé dynamiquement par Google pour ne pas griller le quota
            const nextPollDelay = data.pollingIntervalMillis || 5000;
            clearInterval(scanIntervalId);
            scanIntervalId = setInterval(fetchMessages, nextPollDelay);

        } catch (error) {
            console.error("[YouTube] Erreur de récupération des messages OAuth :", error.message);
            if (error.code === 404 || error.code === 403) {
                console.log("[YouTube] Le chat est indisponible ou fermé.");
                stopChatPolling();
            }
        }
    };

    scanIntervalId = setInterval(fetchMessages, 5000);
}

function stopChatPolling() {
    if (scanIntervalId) { clearInterval(scanIntervalId); scanIntervalId = null; }
    lastPageToken = null;
}

function disconnect() {
    stopChatPolling();
    if (liveCheckIntervalId) { clearInterval(liveCheckIntervalId); liveCheckIntervalId = null; }
    console.log("[YouTube] Module déconnecté.");
}

module.exports = { init, getAuthUrl, handleCallback, connect, disconnect, onAirWakeUp, onAirSleep };
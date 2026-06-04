const { google } = require('googleapis');
const axios = require('axios'); // Conservé pour le polling du chat si nécessaire
const db = require('../core/database');

let scanIntervalId = null; // Stockera le Timeout de polling du chat
let lastPageToken = null;
let lastMessageTimestamp = 0;

// Variables mémorisées au démarrage pour exécution différée
let cachedOnMessage = null;
let cachedOnMemberListUpdate = null;
let updateOnAirStatus = null;

// Instance globale du client OAuth2 de Google
let oauth2Client = null;

/**
 * Initialise le client OAuth2 avec les clés du fichier .env
 * @returns {boolean} true si des tokens validés existent déjà, false sinon
 */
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
        const savedTokens = await db.getTokens('youtube');
        if (savedTokens) {
            oauth2Client.setCredentials(savedTokens);
            console.log("[YouTube] Jetons OAuth persistants chargés depuis la base de données.");
            return true;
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
        access_type: 'offline', 
        prompt: 'consent',       
        scope: [
            'https://www.googleapis.com/auth/youtube.readonly',
            'https://www.googleapis.com/auth/youtube.force-ssl' 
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

        await db.saveTokens('youtube', tokens);
        console.log("[YouTube] Authentification OAuth réussie et jetons sauvegardés en BDD !");
        return true;
    } catch (error) {
        console.error("[YouTube] Erreur lors de l'échange du code OAuth :", error.message);
        return false;
    }
}

/**
 * Liaison initiale agnostique au boot du serveur
 */
function connect(config, onMessage, onMemberListUpdate, onStreamEvent, onAirCallback) {
    console.log(`[YouTube] Module chargé. En attente du signal On Air.`);
    
    cachedOnMessage = onMessage;
    cachedOnMemberListUpdate = onMemberListUpdate;
    updateOnAirStatus = onAirCallback;
}

/**
 * 🔴 Appelé automatiquement par server.js quand l'application passe On Air
 * 🔥 SÉCURITÉ CONSOLIDÉE : Valide la viabilité des structures de tokens avant d'allumer le bouton
 */
function onAirWakeUp(platformConfig) {
    console.log("[YouTube] Réveil ! Lancement de la détection du direct...");
    
    // 🛡️ Vérification 1 : L'infrastructure OAuth est-elle instanciée ?
    if (!oauth2Client || !oauth2Client.credentials) {
        console.error("[YouTube] Échec critique de réveil : Aucun jeton OAuth valide en mémoire.");
        return false; // ❌ Déclenche immédiatement le Rollback transactionnel du bouton dans server.js
    }

    // 🛡️ Vérification 2 : Contient-on les clés minimales pour espérer un rafraîchissement d'API ?
    const creds = oauth2Client.credentials;
    if (!creds.access_token && !creds.refresh_token) {
        console.error("[YouTube] Échec critique de réveil : Structure de jetons d'accès vide ou corrompue.");
        return false; // ❌ Déclenche le Rollback
    }

    // Lancement de la détection en tâche de fond (Le serveur est sécurisé, le bouton reste rouge)
    checkLiveStatus(platformConfig.channelId, cachedOnMessage, cachedOnMemberListUpdate);
    return true; // 🟢 Autorisation d'allumage accordée au serveur
}

/**
 * ⚫ Appelé automatiquement par server.js à la fin du stream ou sur arrêt manuel
 */
function onAirSleep() {
    console.log("[YouTube] Sommeil ! Arrêt des requêtes et du polling du tchat.");
    disconnect(); 
}

/**
 * Vérifie le statut du live en utilisant les privilèges du compte connecté
 */
async function checkLiveStatus(channelId, onMessage, onMemberListUpdate) {
    if (scanIntervalId) return; // Si le tchat tourne déjà, pas besoin de chercher une seconde fois

    try {
        console.log("[YouTube] Recherche d'un direct actif via l'API OAuth...");
        const youtube = google.youtube({ version: 'v3', auth: oauth2Client });

        const response = await youtube.liveBroadcasts.list({
            part: 'id,snippet',
            broadcastStatus: 'active',
            broadcastType: 'all'
        });

        if (response.data.items && response.data.items.length > 0) {
            const broadcast = response.data.items[0];
            const videoId = broadcast.id;
            console.log(`[YouTube] Live détecté en direct ! (ID: ${videoId})`);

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
                console.log("[YouTube] Le tchat en direct n'est pas encore disponible sur ce live.");
            }
        } else {
            console.log("[YouTube] Aucun live actif détecté (Vérification OAuth OK).");
        }
    } catch (error) {
        console.error("[YouTube] Erreur lors du check de live OAuth :", error.message);

        // Si Google renvoie une erreur de Quota (403) ou d'authentification expirée (401),
        // on ordonne immédiatement au serveur de faire un Rollback global et d'éteindre le bouton.
        if (error.code === 403 || error.code === 401 || error.message.includes('quota')) {
            console.error("🚨 [YouTube] Erreur fatale d'API. Envoi d'un signal d'extinction d'urgence au serveur...");
            
            if (updateOnAirStatus) {
                updateOnAirStatus(false); // 💥 Force le serveur à repasser instantanément à "HORS LIGNE"
            }
        }
    }
}

/**
 * Récupération des messages en boucle via un Timeout Récursif sécurisé
 */
function startChatPolling(liveChatId, youtubeInstance, onMessage, onMemberListUpdate) {
    // 🛡️ SÉCURITÉ ANTI-DOUBLON : On nettoie toute boucle préexistante fantôme
    if (scanIntervalId) {
        clearTimeout(scanIntervalId);
        scanIntervalId = null;
    }

    lastMessageTimestamp = Date.now();
    lastPageToken = null;
    let isPollingActive = true;

    const fetchMessages = async () => {
        if (!isPollingActive) return;

        let nextPollDelay = 5000; 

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

                if (onMemberListUpdate) onMemberListUpdate('youtube', currentMembers);

                const latestItem = data.items[data.items.length - 1];
                lastMessageTimestamp = new Date(latestItem.snippet.publishedAt).getTime();
            }

            // On s'aligne rigoureusement sur l'intervalle recommandé par Google
            nextPollDelay = data.pollingIntervalMillis || 5000;

        } catch (error) {
            console.error("[YouTube] Erreur de récupération des messages OAuth :", error.message);
            if (error.code === 404 || error.code === 403) {
                console.log("[YouTube] Le chat est indisponible ou fermé. Arrêt du processus.");
                isPollingActive = false;
                stopChatPolling();
                return;
            }
        }

        // Relance la fonction uniquement lorsque le traitement précédent est finalisé
        scanIntervalId = setTimeout(fetchMessages, nextPollDelay);
    };

    // Premier déclenchement
    scanIntervalId = setTimeout(fetchMessages, 1000);
}

function stopChatPolling() {
    if (scanIntervalId) { 
        clearTimeout(scanIntervalId); 
        scanIntervalId = null; 
    }
    lastPageToken = null;
}

function disconnect() {
    stopChatPolling();
    console.log("[YouTube] Module déconnecté et remis en veille.");
}

module.exports = { init, getAuthUrl, handleCallback, connect, disconnect, onAirWakeUp, onAirSleep };
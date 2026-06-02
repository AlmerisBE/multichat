const axios = require('axios');

let scanIntervalId = null;
let liveCheckIntervalId = null;
let lastPageToken = null;
let lastMessageTimestamp = 0;

/**
 * Initialise et connecte le module YouTube
 * @param {Object} config - Extrait de config.json (contient le channelId)
 * @param {Function} onMessage - Le callback du script principal (dispatchMessage)
 */
function connect(config, onMessage) {
    console.log(`[YouTube] Module activé pour la chaîne : ${config.channelId}`);
    
    const apiKey = process.env.YOUTUBE_API_KEY;
    if (!apiKey) {
        console.error("[YouTube] Erreur : YOUTUBE_API_KEY est manquante dans le fichier .env");
        return;
    }

    // Algorithme principal : On cherche un live. Si on en trouve un, on bascule sur l'écoute du chat.
    // On vérifie l'état du live toutes les 2 minutes au cas où le stream s'arrête ou change.
    checkLiveStatus(config.channelId, apiKey, onMessage);
    liveCheckIntervalId = setInterval(() => {
        checkLiveStatus(config.channelId, apiKey, onMessage);
    }, 120000); 
}

/**
 * Vérifie si la chaîne est en live et récupère l'ID du chat
 */
async function checkLiveStatus(channelId, apiKey, onMessage) {
    // Si on écoute déjà un chat actif, pas besoin de chercher un nouveau live
    if (scanIntervalId) return;

    try {
        console.log("[YouTube] Recherche d'un direct public en cours...");
        
        // 1. Appel de l'API de recherche pour voir si la chaîne est en "live"
        const searchUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&channelId=${channelId}&type=video&eventType=live&key=${apiKey}`;
        const searchResponse = await axios.get(searchUrl);

        if (searchResponse.data.items && searchResponse.data.items.length > 0) {
            const videoId = searchResponse.data.items[0].id.videoId;
            const videoTitle = searchResponse.data.items[0].snippet.title;
            console.log(`[YouTube] Live détecté ! "${videoTitle}" (ID: ${videoId})`);

            // 2. Récupérer l'activeLiveChatId associé à cette vidéo
            const videoUrl = `https://www.googleapis.com/youtube/v3/videos?part=liveStreamingDetails&id=${videoId}&key=${apiKey}`;
            const videoResponse = await axios.get(videoUrl);
            
            const liveDetails = videoResponse.data.items[0]?.liveStreamingDetails;
            const liveChatId = liveDetails?.activeLiveChatId;

            if (liveChatId) {
                console.log(`[YouTube] Connexion réussie au Live Chat (ID: ${liveChatId})`);
                startChatPolling(liveChatId, apiKey, onMessage);
            } else {
                console.log("[YouTube] Impossible de récupérer l'ID du chat (le live est peut-être en train de se couper).");
            }
        } else {
            console.log("[YouTube] Aucun live actif détecté.");
        }
    } catch (error) {
        console.error("[YouTube] Erreur lors de la recherche de live :", error.response?.data?.error?.message || error.message);
    }
}

/**
 * Démarre la boucle d'interrogation (polling) du chat YouTube
 */
function startChatPolling(liveChatId, apiKey, onMessage) {
    // Initialisation des compteurs temporels pour éviter d'importer l'historique ancien au démarrage
    lastMessageTimestamp = Date.now();
    lastPageToken = null;

    // YouTube demande de respecter un délai d'attente imposé par leur API (pollingIntervalMillis)
    // Par défaut, on commence toutes les 10 secondes, l'API ajustera ce délai dynamiquement.
    let currentInterval = 10000;

    const fetchMessages = async () => {
        try {
            let chatUrl = `https://www.googleapis.com/youtube/v3/liveChat/messages?liveChatId=${liveChatId}&part=snippet,authorDetails&key=${apiKey}`;
            if (lastPageToken) {
                chatUrl += `&pageToken=${lastPageToken}`;
            }

            const response = await axios.get(chatUrl);
            const data = response.data;

            // Mettre à jour le jeton de page pour la prochaine requête
            lastPageToken = data.nextPageToken;

            // Ajuster le délai selon les recommandations de YouTube (évite de se faire bannir l'API)
            if (data.pollingIntervalMillis && data.pollingIntervalMillis !== currentInterval) {
                currentInterval = data.pollingIntervalMillis;
                clearInterval(scanIntervalId);
                scanIntervalId = setInterval(fetchMessages, currentInterval);
                console.log(`[YouTube] Fréquence de rafraîchissement ajustée à : ${currentInterval}ms`);
            }

            // Traitement des messages reçus
            if (data.items && data.items.length > 0) {
                data.items.forEach(item => {
                    const messageTime = new Date(item.snippet.publishedAt).getTime();

                    // Sécurité : On ne traite le message que s'il est plus récent que notre dernier check
                    if (messageTime > lastMessageTimestamp) {
                        
                        // Standardisation du message pour le serveur principal
                        const messageStandardise = {
                            platform: 'youtube',
                            author: item.authorDetails.displayName,
                            text: item.snippet.displayMessage,
                            color: item.authorDetails.isChatOwner ? '#FF0000' : '#FF4500', // Rouge pour le streamer, Orange pour les viewers
                            timestamp: messageTime
                        };

                        // Envoi au chef d'orchestre
                        onMessage(messageStandardise);
                    }
                });

                // Mettre à jour le timestamp de référence avec le dernier message reçu
                const latestItem = data.items[data.items.length - 1];
                lastMessageTimestamp = new Date(latestItem.snippet.publishedAt).getTime();
            }

        } catch (error) {
            console.error("[YouTube] Erreur lors de la récupération des messages :", error.message);
            
            // Si l'erreur indique que le chat est expiré ou fermé (Code 403/404)
            if (error.response?.status === 404 || error.response?.status === 403) {
                console.log("[YouTube] Le chat semble fermé. Retour à la recherche de live.");
                stopChatPolling();
            }
        }
    };

    // Lancer la boucle de scan
    scanIntervalId = setInterval(fetchMessages, currentInterval);
}

/**
 * Arrête le scan du chat actuel
 */
function stopChatPolling() {
    if (scanIntervalId) {
        clearInterval(scanIntervalId);
        scanIntervalId = null;
    }
    lastPageToken = null;
}

/**
 * Déconnexion complète du module lors de l'arrêt du serveur
 */
function disconnect() {
    stopChatPolling();
    if (liveCheckIntervalId) {
        clearInterval(liveCheckIntervalId);
        liveCheckIntervalId = null;
    }
    console.log("[YouTube] Module déconnecté proprement.");
}

module.exports = { connect, disconnect };
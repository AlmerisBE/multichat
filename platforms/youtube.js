const axios = require('axios');

let scanIntervalId = null;
let liveCheckIntervalId = null;
let lastPageToken = null;
let lastMessageTimestamp = 0;

function connect(config, onMessage) {
    console.log(`[YouTube] Module activé pour le compte de marque : ${config.channelId}`);
    
    const apiKey = process.env.YOUTUBE_API_KEY;
    if (!apiKey) {
        console.error("[YouTube] Erreur : YOUTUBE_API_KEY manquante dans le .env");
        return;
    }

    // Extraction et polling
    checkLiveStatus(config.channelId, apiKey, onMessage);
    liveCheckIntervalId = setInterval(() => {
        checkLiveStatus(config.channelId, apiKey, onMessage);
    }, 120000); 
}

/**
 * Détection du live par scraping de l'URL publique (Bypasse le bug Workspace/Brand Account)
 */
async function checkLiveStatus(channelId, apiKey, onMessage) {
    if (scanIntervalId) return;

    try {
        console.log("[YouTube] Recherche d'un direct public via URL directe...");
        
        // On interroge la page de live publique de la chaîne
        const targetUrl = `https://www.youtube.com/channel/${channelId}/live`;
        const response = await axios.get(targetUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }
        });

        // Si la chaîne est en live, le code source de la page contient l'ID de la vidéo sous forme "videoID":"XXXXX" ou "canonical":".../watch?v=XXXXX"
        const html = response.data;
        const match = html.match(/"liveStreamabilityRenderer":{"videoId":"([^"]+)"/);

        if (match && match[1]) {
            const videoId = match[1];
            console.log(`[YouTube] Live détecté en mode contournement Workspace ! (ID: ${videoId})`);

            // 2. Maintenant qu'on a le videoId de manière publique, on utilise l'API pour avoir le Chat ID (Autorisé en anonyme)
            const videoUrl = `https://www.googleapis.com/youtube/v3/videos?part=liveStreamingDetails&id=${videoId}&key=${apiKey}`;
            const videoResponse = await axios.get(videoUrl);
            
            const liveDetails = videoResponse.data.items[0]?.liveStreamingDetails;
            const liveChatId = liveDetails?.activeLiveChatId;

            if (liveChatId) {
                console.log(`[YouTube] Connexion réussie au Live Chat (ID: ${liveChatId})`);
                startChatPolling(liveChatId, apiKey, onMessage);
            } else {
                console.log("[YouTube] Live détecté, mais le chat n'est pas encore actif.");
            }
        } else {
            console.log("[YouTube] Aucun live actif détecté (Vérification URL OK).");
        }
    } catch (error) {
        console.error("[YouTube] Erreur lors du check de l'URL de live :", error.message);
    }
}

function startChatPolling(liveChatId, apiKey, onMessage) {
    lastMessageTimestamp = Date.now();
    lastPageToken = null;
    let currentInterval = 10000;

    const fetchMessages = async () => {
        try {
            let chatUrl = `https://www.googleapis.com/youtube/v3/liveChat/messages?liveChatId=${liveChatId}&part=snippet,authorDetails&key=${apiKey}`;
            if (lastPageToken) chatUrl += `&pageToken=${lastPageToken}`;

            const response = await axios.get(chatUrl);
            const data = response.data;
            lastPageToken = data.nextPageToken;

            if (data.pollingIntervalMillis && data.pollingIntervalMillis !== currentInterval) {
                currentInterval = data.pollingIntervalMillis;
                clearInterval(scanIntervalId);
                scanIntervalId = setInterval(fetchMessages, currentInterval);
            }

            if (data.items && data.items.length > 0) {
                data.items.forEach(item => {
                    const messageTime = new Date(item.snippet.publishedAt).getTime();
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
                const latestItem = data.items[data.items.length - 1];
                lastMessageTimestamp = new Date(latestItem.snippet.publishedAt).getTime();
            }
        } catch (error) {
            console.error("[YouTube] Erreur de récupération des messages :", error.message);
            if (error.response?.status === 404 || error.response?.status === 403) {
                console.log("[YouTube] Le chat semble fermé.");
                stopChatPolling();
            }
        }
    };

    scanIntervalId = setInterval(fetchMessages, currentInterval);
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

module.exports = { connect, disconnect };
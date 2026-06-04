const BaseOAuthPlatform = require('../core/BaseOAuthPlatform');
const { google } = require('googleapis');

class YouTubePlatform extends BaseOAuthPlatform {
    constructor(config) {
        // Envoi des configurations d'API à la classe mère générique OAuth
        super('youtube', config, {
            clientId: process.env.YOUTUBE_CLIENT_ID,
            clientSecret: process.env.YOUTUBE_CLIENT_SECRET,
            redirectUri: 'https://multichat.home.almeris.net/auth/youtube/callback',
            authEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
            tokenEndpoint: 'https://oauth2.googleapis.com/token'
        });

        this.oauth2Client = null;
        this.scanIntervalId = null; 
        this.lastPageToken = null;
        this.lastMessageTimestamp = 0;
        this.isPollingActive = false;
    }

    /**
     * Instanciation du client d'API Google spécifique
     * Invoqué automatiquement par BaseOAuthPlatform lors d'un init() réussi
     * @private
     */
    _applyCredentials() {
        this.oauth2Client = new google.auth.OAuth2(this.clientId, this.clientSecret, this.redirectUri);
        this.oauth2Client.setCredentials(this.tokens);
    }

    /**
     * Surcharge de la génération d'URL via le SDK officiel de Google
     */
    getAuthUrl() {
        if (!this.oauth2Client) return null;

        return this.oauth2Client.generateAuthUrl({
            access_type: 'offline', 
            prompt: 'consent',       
            scope: [
                'https://www.googleapis.com/auth/youtube.readonly',
                'https://www.googleapis.com/auth/youtube.force-ssl' 
            ]
        });
    }

    /**
     * Surcharge de l'échange de jeton via le SDK officiel de Google
     */
    async handleCallback(code) {
        try {
            const { tokens } = await this.oauth2Client.getToken(code);
            this.tokens = tokens;
            this.oauth2Client.setCredentials(tokens);

            const db = require('../core/DatabaseManager');
            await db.saveTokens('youtube', tokens);
            console.log("[YOUTUBE] Authentification Google OAuth validée et synchronisée.");
            return true;
        } catch (error) {
            console.error("[YOUTUBE] Échec de l'échange du code d'accès Google :", error.message);
            return false;
        }
    }

    connect() {
        console.log(`[YOUTUBE] Module initialisé via la couche BaseOAuthPlatform. En attente du direct.`);
    }

    /**
     * 🔴 Cycle Interne : Allumage automatique des services lors du passage On Air
     */
    _startLiveServices() {
        // 🛡️ Vérification de sécurité des structures de jetons héritées
        if (!this.oauth2Client || !this.tokens) {
            console.error("[YOUTUBE] Réveil impossible : Absence de jetons OAuth valides.");
            return false; // Déclenche le Rollback transactionnel immédiat de l'orchestrateur
        }

        if (!this.tokens.access_token && !this.tokens.refresh_token) {
            console.error("[YOUTUBE] Réveil impossible : Les clés d'accès en mémoire sont corrompues.");
            return false; 
        }

        this._checkLiveStatus();
        return true; 
    }

    /**
     * ⚫ Cycle Interne : Extinction et nettoyage lors du passage hors ligne
     */
    _stopLiveServices() {
        this.isPollingActive = false;
        if (this.scanIntervalId) {
            clearTimeout(this.scanIntervalId);
            this.scanIntervalId = null;
        }
        this.lastPageToken = null;
        console.log("[YOUTUBE] Boucle de récupération déconnectée.");
    }

    /**
     * Interroge l'API YouTube pour trouver la diffusion active
     */
    async _checkLiveStatus() {
        try {
            console.log("[YOUTUBE] Requête API : Analyse des diffusions en cours...");
            const youtube = google.youtube({ version: 'v3', auth: this.oauth2Client });

            const response = await youtube.liveBroadcasts.list({
                part: 'id,snippet',
                broadcastStatus: 'active',
                broadcastType: 'all'
            });

            if (response.data.items && response.data.items.length > 0) {
                const videoId = response.data.items[0].id;
                console.log(`[YOUTUBE] Flux en cours d'émission détecté (ID Vidéo: ${videoId})`);

                const videoResponse = await youtube.videos.list({
                    part: 'liveStreamingDetails',
                    id: videoId
                });

                const liveChatId = videoResponse.data.items[0]?.liveStreamingDetails?.activeLiveChatId;

                if (liveChatId) {
                    console.log(`[YOUTUBE] Transition : Connexion au Live Chat ID [${liveChatId}]`);
                    this._startChatPolling(liveChatId, youtube);
                } else {
                    console.log("[YOUTUBE] Tchat indisponible ou désactivé sur ce direct.");
                }
            } else {
                console.log("[YOUTUBE] Aucune diffusion en direct détectée sur cette clé.");
            }
        } catch (error) {
            console.error("[YOUTUBE] Échec de la vérification de statut en arrière-plan :", error.message);

            // 🛡️ ROLLBACK ASYNCHRONE ORCHESTRÉ
            if (error.code === 403 || error.code === 401 || error.message.includes('quota')) {
                console.error("🚨 [YOUTUBE] Limite de quota ou authentification expirée. Ordre de repli général...");
                this.emitRollback(); 
            }
        }
    }

    /**
     * Scrutation récursive et asynchrone des lignes de texte du tchat (Respect strict des quotas)
     */
    _startChatPolling(liveChatId, youtubeInstance) {
        if (this.scanIntervalId) {
            clearTimeout(this.scanIntervalId);
            this.scanIntervalId = null;
        }

        this.lastMessageTimestamp = Date.now();
        this.lastPageToken = null;
        this.isPollingActive = true;

        const fetchMessages = async () => {
            if (!this.isPollingActive) return;

            let nextPollDelay = 5000; 

            try {
                const params = {
                    liveChatId: liveChatId,
                    part: 'snippet,authorDetails',
                    maxResults: 200
                };
                if (this.lastPageToken) params.pageToken = this.lastPageToken;

                const response = await youtubeInstance.liveChatMessages.list(params);
                const data = response.data;
                this.lastPageToken = data.nextPageToken;

                if (data.items && data.items.length > 0) {
                    const currentMembers = [];

                    data.items.forEach(item => {
                        const messageTime = new Date(item.snippet.publishedAt).getTime();
                        const author = item.authorDetails.displayName;
                        
                        if (!currentMembers.includes(author)) {
                            currentMembers.push(author);
                        }

                        if (messageTime > this.lastMessageTimestamp) {
                            const color = item.authorDetails.isChatOwner ? '#FF0000' : '#FF4500';
                            this.emitMessage(author, item.snippet.displayMessage, color);
                        }
                    });

                    this.emitMemberList(currentMembers);

                    const latestItem = data.items[data.items.length - 1];
                    this.lastMessageTimestamp = new Date(latestItem.snippet.publishedAt).getTime();
                }

                // Utilisation de la cadence demandée par Google pour économiser l'API
                nextPollDelay = data.pollingIntervalMillis || 5000;

            } catch (error) {
                console.error("[YOUTUBE] Erreur lors de la récupération du flux :", error.message);
                if (error.code === 404 || error.code === 403) {
                    this._stopLiveServices();
                    return;
                }
            }

            this.scanIntervalId = setTimeout(fetchMessages, nextPollDelay);
        };

        this.scanIntervalId = setTimeout(fetchMessages, 1000);
    }
}

module.exports = YouTubePlatform;
const BasePlatform = require('../core/BasePlatform');
const { google } = require('googleapis');
const express = require('express');
const db = require('../core/database');

class YouTubePlatform extends BasePlatform {
    constructor(config) {
        super('youtube', config);
        this.oauth2Client = null;
        this.scanIntervalId = null; // Remplacera le pointeur global du Timeout récursif
        this.lastPageToken = null;
        this.lastMessageTimestamp = 0;
        this.isPollingActive = false;

        // Informations d'infrastructure d'API Google unifiées
        this.clientId = process.env.YOUTUBE_CLIENT_ID;
        this.clientSecret = process.env.YOUTUBE_CLIENT_SECRET;
        this.redirectUri = 'https://multichat.home.almeris.net/auth/youtube/callback';

        // Initialisation du routeur Express privé du module
        this.router = express.Router();
        this._setupRouter();
    }

    /**
     * Initialise le client OAuth2 avec les clés du fichier .env et SQLite
     */
    async init() {
        if (!this.clientId || !this.clientSecret) {
            console.error("[YOUTUBE] Erreur : YOUTUBE_CLIENT_ID ou SECRET manquant dans le fichier .env");
            return false;
        }

        this.oauth2Client = new google.auth.OAuth2(this.clientId, this.clientSecret, this.redirectUri);

        try {
            const savedTokens = await db.getTokens('youtube');
            if (savedTokens) {
                this.oauth2Client.setCredentials(savedTokens);
                console.log("[YOUTUBE] Jetons OAuth persistants chargés depuis la base de données.");
                return true;
            }
        } catch (e) {
            console.error("[YOUTUBE] Erreur lors du chargement des jetons BDD :", e.message);
        }

        return false;
    }

    /**
     * Génère l'URL d'authentification Google unique pour l'utilisateur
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
     * Échange le code temporaire de Google contre des Tokens d'accès longue durée
     */
    async handleCallback(code) {
        try {
            const { tokens } = await this.oauth2Client.getToken(code);
            this.oauth2Client.setCredentials(tokens);

            await db.saveTokens('youtube', tokens);
            console.log("[YOUTUBE] Authentification OAuth réussie et jetons sauvegardés en BDD !");
            return true;
        } catch (error) {
            console.error("[YOUTUBE] Erreur lors de l'échange du code OAuth :", error.message);
            return false;
        }
    }

    /**
     * Liaison initiale (Gérée nativement par l'infrastructure événementielle de BasePlatform)
     */
    connect() {
        console.log(`[YOUTUBE] Module chargé et synchronisé en attente du signal On Air.`);
    }

    /**
     * 🔴 Cycle Interne : Allumage automatique lors du passage On Air
     * Déclenché automatiquement par BasePlatform.onAirWakeUp() après validation
     */
    _startLiveServices() {
        // 🛡️ Vérification 1 : L'infrastructure OAuth est-elle instanciée ?
        if (!this.oauth2Client || !this.oauth2Client.credentials) {
            console.error("[YOUTUBE] Échec critique de réveil : Aucun jeton OAuth valide en mémoire.");
            return false; // ❌ Déclenche immédiatement le Rollback transactionnel du bouton dans server.js
        }

        // 🛡️ Vérification 2 : Dispose-t-on des clés requises pour interroger ou rafraîchir l'API ?
        const creds = this.oauth2Client.credentials;
        if (!creds.access_token && !creds.refresh_token) {
            console.error("[YOUTUBE] Échec critique de réveil : Structure de jetons d'accès vide ou corrompue.");
            return false; // ❌ Déclenche le Rollback
        }

        // Lancement asynchrone de la détection (Le serveur est sécurisé, le bouton reste actif)
        this._checkLiveStatus();
        return true; 
    }

    /**
     * ⚫ Cycle Interne : Extinction automatique lors du passage hors ligne
     * Déclenché automatiquement par BasePlatform.onAirSleep()
     */
    _stopLiveServices() {
        this.isPollingActive = false;
        if (this.scanIntervalId) {
            clearTimeout(this.scanIntervalId);
            this.scanIntervalId = null;
        }
        this.lastPageToken = null;
        console.log("[YOUTUBE] Services de scrutation et boucle de tchat désactivés.");
    }

    /**
     * Vérifie le statut du live en utilisant les privilèges du compte connecté
     */
    async _checkLiveStatus() {
        try {
            console.log("[YOUTUBE] Recherche d'un direct actif via l'API OAuth...");
            const youtube = google.youtube({ version: 'v3', auth: this.oauth2Client });

            const response = await youtube.liveBroadcasts.list({
                part: 'id,snippet',
                broadcastStatus: 'active',
                broadcastType: 'all'
            });

            if (response.data.items && response.data.items.length > 0) {
                const broadcast = response.data.items[0];
                const videoId = broadcast.id;
                console.log(`[YOUTUBE] Live détecté en direct ! (ID: ${videoId})`);

                const videoResponse = await youtube.videos.list({
                    part: 'liveStreamingDetails',
                    id: videoId
                });

                const liveDetails = videoResponse.data.items[0]?.liveStreamingDetails;
                const liveChatId = liveDetails?.activeLiveChatId;

                if (liveChatId) {
                    console.log(`[YOUTUBE] Connexion au Live Chat validée (ID: ${liveChatId})`);
                    this._startChatPolling(liveChatId, youtube);
                } else {
                    console.log("[YOUTUBE] Le chat en direct n'est pas encore disponible sur ce live.");
                }
            } else {
                console.log("[YOUTUBE] Aucun live actif détecté (Vérification OAuth OK).");
            }
        } catch (error) {
            console.error("[YOUTUBE] Erreur lors du check de live OAuth :", error.message);

            // 🛡️ ROLLBACK ASYNCHRONE : Si quota dépassé ou token expiré, on signale le repli général
            if (error.code === 403 || error.code === 401 || error.message.includes('quota')) {
                console.error("🚨 [YOUTUBE] Erreur fatale d'API (Quota/Auth). Envoi du signal de repli d'urgence...");
                this.emitRollback(); // Déclenche le basculement automatique du bouton vers VEILLE !
            }
        }
    }

    /**
     * Récupération des messages en boucle via un Timeout Récursif sécurisé
     */
    _startChatPolling(liveChatId, youtubeInstance) {
        // Sécurité anti-doublon : On nettoie toute boucle active orpheline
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
                            
                            // Émission normalisée via le transmetteur de la classe BasePlatform
                            this.emitMessage(author, item.snippet.displayMessage, color);
                        }
                    });

                    // Transmission sécurisée de la liste des participants
                    this.emitMemberList(currentMembers);

                    const latestItem = data.items[data.items.length - 1];
                    this.lastMessageTimestamp = new Date(latestItem.snippet.publishedAt).getTime();
                }

                // Respect strict du délai d'attente imposé dynamiquement par Google pour protéger les quotas
                nextPollDelay = data.pollingIntervalMillis || 5000;

            } catch (error) {
                console.error("[YOUTUBE] Erreur de récupération des messages OAuth :", error.message);
                if (error.code === 404 || error.code === 403) {
                    console.log("[YOUTUBE] Le chat est indisponible ou fermé. Arrêt de la scrutation.");
                    this._stopLiveServices();
                    return;
                }
            }

            // Relancement récursif uniquement après la finalisation totale du traitement précédent
            this.scanIntervalId = setTimeout(fetchMessages, nextPollDelay);
        };

        this.scanIntervalId = setTimeout(fetchMessages, 1000);
    }

    /**
     * Configuration des routes Express du module (OAuth)
     * @private
     */
    _setupRouter() {
        // Route : https://multichat.home.almeris.net/auth/youtube/callback
        this.router.get('/callback', async (req, res) => {
            const code = req.query.code;
            try {
                const success = await this.handleCallback(code);
                if (success) {
                    res.send("Authentification Google réussie ! Vos jetons YouTube sont enregistrés. Vous pouvez fermer cette fenêtre.");
                    
                    // Réinitialisation d'allumage en temps réel
                    this._stopLiveServices();
                    if (this.isOnAir) {
                        this._startLiveServices();
                    }
                } else {
                    res.status(400).send("Échec de l'authentification Google.");
                }
            } catch (e) {
                res.status(500).send("Erreur callback YouTube : " + e.message);
            }
        });
    }
}

module.exports = YouTubePlatform;
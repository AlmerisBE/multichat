const { google } = require('googleapis');

class YouTubeEventManager {
    constructor(config, authManager, eventEmitterCallback) {
        this.config = config;
        this.auth = authManager;
        this.emitToPlatform = eventEmitterCallback; // Format: (type, data)
        this.scanIntervalId = null;
        this.lastPageToken = null;
        this.lastMessageTimestamp = 0;
        this.isPollingActive = false;
    }

    start() {
        // Validation amont de la viabilité des jetons encapsulés
        if (!this.auth.oauth2Client || !this.auth.tokens) {
            console.error("[YOUTUBE-EVENTS] Réveil impossible : Absence de jetons OAuth valides.");
            return false;
        }
        const creds = this.auth.tokens;
        if (!creds.access_token && !creds.refresh_token) {
            console.error("[YOUTUBE-EVENTS] Réveil impossible : Structure de jetons d'accès corrompue.");
            return false;
        }

        this.isPollingActive = true;
        this._checkLiveStatus();
        return true;
    }

    stop() {
        this.isPollingActive = false;
        if (this.scanIntervalId) {
            clearTimeout(this.scanIntervalId);
            this.scanIntervalId = null;
        }
        this.lastPageToken = null;
        console.log("[YOUTUBE-EVENTS] Services de scrutation et boucle de tchat désactivés.");
    }

    async _checkLiveStatus() {
        try {
            console.log("[YOUTUBE-EVENTS] Requête API : Analyse des diffusions en cours...");
            const youtube = google.youtube({ version: 'v3', auth: this.auth.oauth2Client });

            const response = await youtube.liveBroadcasts.list({
                part: 'id,snippet',
                broadcastStatus: 'active',
                broadcastType: 'all'
            });

            if (response.data.items && response.data.items.length > 0) {
                const videoId = response.data.items[0].id;
                console.log(`[YOUTUBE-EVENTS] Flux en cours d'émission détecté (ID Vidéo: ${videoId})`);

                const videoResponse = await youtube.videos.list({
                    part: 'liveStreamingDetails',
                    id: videoId
                });

                const liveChatId = videoResponse.data.items[0]?.liveStreamingDetails?.activeLiveChatId;

                if (liveChatId) {
                    console.log(`[YOUTUBE-EVENTS] Transition : Connexion au Live Chat ID [${liveChatId}]`);
                    this._startChatPolling(liveChatId, youtube);
                } else {
                    console.log("[YOUTUBE-EVENTS] Tchat indisponible ou désactivé sur ce direct.");
                }
            } else {
                console.log("[YOUTUBE-EVENTS] Aucune diffusion en direct détectée sur cette clé.");
            }
        } catch (error) {
            console.error("[YOUTUBE-EVENTS] Échec de la vérification de statut en arrière-plan :", error.message);

            if (error.code === 403 || error.code === 401 || error.message.includes('quota')) {
                console.error("🚨 [YOUTUBE-EVENTS] Limite de quota ou auth expirée. Ordre de repli...");
                this.emitToPlatform('rollback', null);
            }
        }
    }

    _startChatPolling(liveChatId, youtubeInstance) {
        if (this.scanIntervalId) {
            clearTimeout(this.scanIntervalId);
            this.scanIntervalId = null;
        }

        this.lastMessageTimestamp = Date.now();
        this.lastPageToken = null;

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
                        const messageType = item.snippet.type;
                        
                        if (!currentMembers.includes(author)) {
                            currentMembers.push(author);
                        }

                        if (messageTime > this.lastMessageTimestamp) {
                            const isOwner = item.authorDetails.isChatOwner;
                            const defaultColor = isOwner ? '#FF0000' : '#FF4500';

                            switch (messageType) {
                                case 'superChatEvent':
                                    const scDetails = item.snippet.superChatDetails;
                                    if (scDetails) {
                                        // 1. On log l'événement riche système comme avant
                                        this.emitToPlatform('event', { 
                                            type: 'superchat', 
                                            username: author, 
                                            detail_text: `A envoyé un Super Chat de ${scDetails.amountDisplayString} ! ${scDetails.userCommentary ? `"${scDetails.userCommentary}"` : ''}` 
                                        });
                                        
                                        // 2. 🔥 NOUVEAU : On envoie un message enrichi au chat avec le flag "isHighlight"
                                        this.emitToPlatform('message', { 
                                            author, 
                                            text: scDetails.userCommentary || "", 
                                            color: '#FFD700',
                                            isHighlight: true,
                                            meta: {
                                                type: 'superchat',
                                                amount: scDetails.amountDisplayString
                                            }
                                        });
                                    }
                                    break;

                                case 'superStickerEvent':
                                    const ssDetails = item.snippet.superStickerDetails;
                                    if (ssDetails) {
                                        this.emitToPlatform('event', { type: 'superchat', username: author, detail_text: `A envoyé un Super Sticker de ${ssDetails.amountDisplayString} !` });
                                        
                                        // Un sticker n'a pas de texte, on génère un message de soutien mis en avant
                                        this.emitToPlatform('message', { 
                                            author, 
                                            text: "A envoyé un Super Sticker !", 
                                            color: '#FFD700',
                                            isHighlight: true,
                                            meta: {
                                                type: 'supersticker',
                                                amount: ssDetails.amountDisplayString
                                            }
                                        });
                                    }
                                    break;

                                case 'memberMilestoneChatEvent':
                                    const memberDetails = item.snippet.memberMilestoneChatEventDetails;
                                    const months = memberDetails?.memberLevelName || 'Soutien';
                                    this.emitToPlatform('event', { type: 'sub', username: author, detail_text: `S'est abonné à la chaîne ! (Niveau: ${months})` });
                                    
                                    this.emitToPlatform('message', { 
                                        author, 
                                        text: memberDetails?.userCommentary || "Devient membre de la chaîne !", 
                                        color: '#00FFCC',
                                        isHighlight: true,
                                        meta: {
                                            type: 'member_milestone',
                                            detail: months
                                        }
                                    });
                                    break;

                                case 'membershipGiftingEvent':
                                    const giftDetails = item.snippet.membershipGiftingEventDetails;
                                    if (giftDetails) {
                                        const count = giftDetails.giftMembershipsCount || 1;
                                        this.emitToPlatform('event', { type: 'sub_gift', username: author, detail_text: `A offert ${count} abonnements de membre à la communauté !` });
                                        
                                        this.emitToPlatform('message', { 
                                            author, 
                                            text: `A offert ${count} abonnements de membre à la communauté ! 🎁`, 
                                            color: '#00FFCC',
                                            isHighlight: true,
                                            meta: {
                                                type: 'membership_gift',
                                                count: count
                                            }
                                        });
                                    }
                                    break;

                                case 'textMessageEvent':
                                default:
                                    this.emitToPlatform('message', { author, text: item.snippet.displayMessage, color: defaultColor });
                                    break;
                            }
                    });

                    this.emitToPlatform('members', currentMembers);

                    const latestItem = data.items[data.items.length - 1];
                    this.lastMessageTimestamp = new Date(latestItem.snippet.publishedAt).getTime();
                }

                nextPollDelay = data.pollingIntervalMillis || 5000;

            } catch (error) {
                console.error("[YOUTUBE-EVENTS] Erreur lors de la récupération du flux :", error.message);
                if (error.code === 404 || error.code === 403) {
                    this.stop();
                    return;
                }
            }

            this.scanIntervalId = setTimeout(fetchMessages, nextPollDelay);
        };

        this.scanIntervalId = setTimeout(fetchMessages, 1000);
    }
}

module.exports = YouTubeEventManager;
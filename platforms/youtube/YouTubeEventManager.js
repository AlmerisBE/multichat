const { google } = require('googleapis');
const Logger = require('../../core/utils/Logger');

class YouTubeEventManager {
    constructor(config, authManager, eventEmitterCallback) {
        this.config = config;
        this.auth = authManager;
        this.emitToPlatform = eventEmitterCallback; // Format: (type, data)
        this.scanIntervalId = null;
        this.liveCheckIntervalId = null; // Pointeur pour la boucle de recherche passive
        this.lastPageToken = null;
        this.lastMessageTimestamp = 0;
        this.isPollingActive = false;
    }

    /**
     * Démarre l'écoute passive ou active
     */
    start() {
        if (!this.auth.oauth2Client || !this.auth.tokens) {
            Logger.error("[YOUTUBE-EVENTS] Réveil impossible : Absence de jetons OAuth valides.");
            return false;
        }
        const creds = this.auth.tokens;
        if (!creds.access_token && !creds.refresh_token) {
            Logger.error("[YOUTUBE-EVENTS] Réveil impossible : Structure de jetons d'accès corrompue.");
            return false;
        }

        this.isPollingActive = true;
        this._checkLiveStatus(); // Lancement de la première vérification
        return true;
    }

    /**
     * Arrête proprement les boucles (Mise en sommeil On Air)
     */
    stop() {
        this.isPollingActive = false;
        this._clearAllTimers();
        this.lastPageToken = null;
        Logger.info("[YOUTUBE-EVENTS] Services de scrutation et boucle de tchat mis en veille.");
    }

    /**
     * Destructeur réseau unifié (Arrêt propre ou reset forcé)
     */
    disconnect() {
        this.isPollingActive = false;
        this._clearAllTimers();
        this.lastPageToken = null;
        Logger.info("[YOUTUBE-EVENTS] Destructeur réseau activé. Module YouTube totalement parqué.");
    }

    /**
     * Centralise le nettoyage des pointeurs de temps Node.js pour éviter les fuites de RAM
     * @private
     */
    _clearAllTimers() {
        if (this.scanIntervalId) {
            clearTimeout(this.scanIntervalId);
            this.scanIntervalId = null;
        }
        if (this.liveCheckIntervalId) {
            clearTimeout(this.liveCheckIntervalId);
            this.liveCheckIntervalId = null;
        }
    }

    /**
     * Interroge l'API YouTube pour trouver la diffusion active
     * @private
     */
    async _checkLiveStatus() {
        if (!this.isPollingActive) return;

        try {
            Logger.info("[YOUTUBE-EVENTS] Requête API : Analyse des diffusions en cours...");
            const youtube = google.youtube({ version: 'v3', auth: this.auth.oauth2Client });

            const response = await youtube.liveBroadcasts.list({
                part: 'id,snippet',
                broadcastStatus: 'active',
                broadcastType: 'all'
            });

            if (response.data.items && response.data.items.length > 0) {
                const videoId = response.data.items[0].id;
                Logger.info(`[YOUTUBE-EVENTS] Flux en cours d'émission détecté (ID Vidéo: ${videoId})`);

                const videoResponse = await youtube.videos.list({
                    part: 'liveStreamingDetails',
                    id: videoId
                });

                const liveChatId = videoResponse.data.items[0]?.liveStreamingDetails?.activeLiveChatId;

                if (liveChatId) {
                    Logger.info(`[YOUTUBE-EVENTS] Transition : Connexion au Live Chat ID [${liveChatId}]`);
                    this._startChatPolling(liveChatId, youtube);
                } else {
                    Logger.info("[YOUTUBE-EVENTS] Tchat indisponible ou désactivé sur ce direct.");
                    this._planNextLiveCheck();
                }
            } else {
                // 🔄 RÉSILIENCE : Aucun live trouvé pour le moment (YouTube digère le flux OBS).
                // On planifie une nouvelle vérification dans 30 secondes pour ne pas abandonner la session.
                Logger.info("[YOUTUBE-EVENTS] Aucun live actif détecté. Nouvelle tentative planifiée dans 30s...");
                this._planNextLiveCheck();
            }
        } catch (error) {
            Logger.error("[YOUTUBE-EVENTS] Échec de la vérification de statut en arrière-plan :", error.message);

            if (error.code === 403 || error.code === 401 || error.message.includes('quota')) {
                Logger.error("🚨 [YOUTUBE-EVENTS] Limite de quota ou auth expirée. Ordre de repli...");
                this.emitToPlatform('rollback', null);
            } else {
                // Sur simple erreur réseau volatile, on réessaie sagement plus tard
                this._planNextLiveCheck();
            }
        }
    }

    /**
     * Planifie la prochaine vérification passive du statut du flux (Économe en quotas)
     * @private
     */
    _planNextLiveCheck() {
        if (!this.isPollingActive) return;
        
        // 🔒 NETTOYAGE STRICT : Évite l'empilement d'intervalles parallèles
        if (this.liveCheckIntervalId) {
            clearTimeout(this.liveCheckIntervalId);
        }
        
        this.liveCheckIntervalId = setTimeout(() => this._checkLiveStatus(), 30000); // Ticks de 30 secondes
    }

    /**
     * Scrutation récursive des lignes de texte du tchat YouTube
     * @private
     */
    _startChatPolling(liveChatId, youtubeInstance) {
        this._clearAllTimers(); // Sécurité : On nettoie les boucles en cours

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
                                        this.emitToPlatform('event', { type: 'superchat', username: author, detail_text: `A envoyé un Super Chat de ${scDetails.amountDisplayString} ! ${scDetails.userCommentary ? `"${scDetails.userCommentary}"` : ''}` });
                                        this.emitToPlatform('message', { author, text: scDetails.userCommentary || "", color: '#FFD700', isHighlight: true, meta: { type: 'superchat', amount: scDetails.amountDisplayString } });
                                    }
                                    break;

                                case 'superStickerEvent':
                                    const ssDetails = item.snippet.superStickerDetails;
                                    if (ssDetails) {
                                        this.emitToPlatform('event', { type: 'superchat', username: author, detail_text: `A envoyé un Super Sticker de ${ssDetails.amountDisplayString} !` });
                                        this.emitToPlatform('message', { author, text: "A envoyé un Super Sticker !", color: '#FFD700', isHighlight: true, meta: { type: 'supersticker', amount: ssDetails.amountDisplayString } });
                                    }
                                    break;

                                case 'memberMilestoneChatEvent':
                                    const memberDetails = item.snippet.memberMilestoneChatEventDetails;
                                    const months = memberDetails?.memberLevelName || 'Soutien';
                                    this.emitToPlatform('event', { type: 'sub', username: author, detail_text: `S'est abonné à la chaîne ! (Niveau: ${months})` });
                                    this.emitToPlatform('message', { author, text: memberDetails?.userCommentary || "Devient membre de la chaîne !", color: '#00FFCC', isHighlight: true, meta: { type: 'member_milestone', detail: months } });
                                    break;

                                case 'membershipGiftingEvent':
                                    const giftDetails = item.snippet.membershipGiftingEventDetails;
                                    if (giftDetails) {
                                        const count = giftDetails.giftMembershipsCount || 1;
                                        this.emitToPlatform('event', { type: 'sub_gift', username: author, detail_text: `A offert ${count} abonnements de membre à la communauté !` });
                                        this.emitToPlatform('message', { author, text: `A offert ${count} abonnements de membre à la communauté ! 🎁`, color: '#00FFCC', isHighlight: true, meta: { type: 'membership_gift', count: count } });
                                    }
                                    break;

                                case 'textMessageEvent':
                                default:
                                    this.emitToPlatform('message', { author, text: item.snippet.displayMessage, color: defaultColor });
                                    break;
                            } // 🧠 L'accolade de fermeture du switch est ici
                        }
                    });

                    this.emitToPlatform('members', currentMembers);

                    const latestItem = data.items[data.items.length - 1];
                    this.lastMessageTimestamp = new Date(latestItem.snippet.publishedAt).getTime();
                }

                const youtubeRecommendedDelay = data.pollingIntervalMillis || 6000;
                nextPollDelay = Math.max(youtubeRecommendedDelay, 6000);
                
                // 🔒 SÉCURITÉ : On ne replanifie la boucle que si AUCUNE erreur n'est survenue
                this.scanIntervalId = setTimeout(fetchMessages, nextPollDelay);

            } catch (error) {
                Logger.error("[YOUTUBE-EVENTS] Erreur lors de la récupération du flux :", error.message);
                if (error.code === 404 || error.code === 403) {
                    this.stop();
                    return;
                }
                
                // 🔄 RÉSILIENCE RÉSEAU : Cooldown de sécurité de 15 secondes protégeant les quotas
                Logger.warn("[YOUTUBE-EVENTS] Erreur temporaire détectée. Application d'un cooldown de sécurité de 15s...");
                this.scanIntervalId = setTimeout(fetchMessages, 15000);
            }
        };

        this.scanIntervalId = setTimeout(fetchMessages, 1000);
    }
}

module.exports = YouTubeEventManager;
const Logger = require('../../../core/utils/Logger');

class YouTubeEventManager {
    constructor(config, authManager, apiClient, eventEmitterCallback) {
        this.config = config;
        this.auth = authManager;
        this.api = apiClient; // ⚡ Injection API
        this.emitToPlatform = eventEmitterCallback; 
        this.scanIntervalId = null;
        this.liveCheckIntervalId = null; 
        this.lastPageToken = null;
        this.lastMessageTimestamp = 0;
        this.isPollingActive = false;
        this.sentMessageIds = new Set();
    }

    /**
     * Démarre l'écoute passive ou active
     */
    start() {
        this.isPollingActive = true;
        this._checkLiveStatus();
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
        this.sentMessageIds.clear();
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
            // ⚡ Le client API gère désormais toute la complexité et le cache de manière transparente
            const liveChatId = await this.api.getActiveLiveChatId();
            this.activeLiveChatId = liveChatId;
            const youtube = await this.api.getClient();

            if (liveChatId) {
                Logger.info(`[YOUTUBE-EVENTS] Connexion au Live Chat ID [${liveChatId}]`);
                this._startChatPolling(liveChatId, youtube);
            } else {
                Logger.info("[YOUTUBE-EVENTS] Aucun live actif trouvé. Nouvelle tentative dans 30s...");
                this._planNextLiveCheck();
            }
        } catch (error) {
            Logger.error("[YOUTUBE-EVENTS] Exception sur la boucle passive :", error.message);
            this._planNextLiveCheck();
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
     * Scrutation récursive des lignes de texte du tchat YouTube avec Polling Adaptatif
     * @private
     */
    _startChatPolling(liveChatId, youtubeInstance) {
        this._clearAllTimers();

        this.lastMessageTimestamp = Date.now();
        this.lastPageToken = null;

        const fetchMessages = async () => {
            if (!this.isPollingActive) return;

            // ⚡ DELAI DE BASE RÉÉVALUÉ (10s = 1800 pts/h)
            let nextPollDelay = 10000;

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

                let hasNewMessages = false;

                if (data.items && data.items.length > 0) {
                    const membersSet = new Set();
                    const nowMs = Date.now();
                    const ACTIVE_MEMBER_WINDOW_MS = 5 * 60 * 1000;

                    data.items.forEach(item => {
                        if (item.id && this.sentMessageIds.has(item.id)) {
                            return; // Ignore l'écho des messages déjà postés depuis Focal
                        }

                        const messageTime = new Date(item.snippet.publishedAt).getTime();
                        const author = item.authorDetails?.displayName;
                        const messageType = item.snippet.type;
                        const isNewActivity = messageTime > this.lastMessageTimestamp;

                        if (author && (isNewActivity || (nowMs - messageTime) <= ACTIVE_MEMBER_WINDOW_MS)) {
                            membersSet.add(author);
                        }

                        // ⚡ Détection d'une VRAIE nouvelle activité
                        if (isNewActivity) {
                            hasNewMessages = true;

                            const isOwner = item.authorDetails?.isChatOwner;
                            const defaultColor = isOwner ? '#FF0000' : '#FF4500';

                            switch (messageType) {
                                case 'superChatEvent': {
                                    const scDetails = item.snippet.superChatDetails;
                                    if (scDetails) {
                                        this.emitToPlatform('event', { type: 'superchat', username: author, detail_text: `A envoyé un Super Chat de ${scDetails.amountDisplayString} !` });
                                        this.emitToPlatform('message', { author, text: scDetails.userCommentary || "", color: '#FFD700', isHighlight: true, meta: { type: 'superchat', amount: scDetails.amountDisplayString } });
                                    }
                                    break;
                                }
                                case 'superStickerEvent': {
                                    const ssDetails = item.snippet.superStickerDetails;
                                    if (ssDetails) {
                                        this.emitToPlatform('event', { type: 'supersticker', username: author, detail_text: `A envoyé un Super Sticker de ${ssDetails.amountDisplayString} !` });
                                        this.emitToPlatform('message', { author, text: "A envoyé un Super Sticker !", color: '#FFD700', isHighlight: true, meta: { type: 'supersticker', amount: ssDetails.amountDisplayString } });
                                    }
                                    break;
                                }
                                case 'newSponsorEvent': {
                                    const sponsorDetails = item.snippet.newSponsorDetails;
                                    const levelLabel = sponsorDetails?.memberLevelName || 'Soutien';
                                    const sponsorText = sponsorDetails?.isUpgrade
                                        ? `A amélioré son adhésion (${levelLabel}) !`
                                        : `Nouveau membre (${levelLabel}) !`;
                                    this.emitToPlatform('event', { type: 'sub', username: author, detail_text: sponsorText });
                                    this.emitToPlatform('message', { author, text: sponsorText, color: '#00FFCC', isHighlight: true, meta: { type: 'member_milestone', detail: levelLabel } });
                                    break;
                                }
                                case 'memberMilestoneChatEvent': {
                                    const memberDetails = item.snippet.memberMilestoneChatEventDetails;
                                    const months = memberDetails?.memberMonth;
                                    const detailLabel = months ? `Membre depuis ${months} mois !` : `S'est abonné !`;
                                    this.emitToPlatform('event', { type: 'sub', username: author, detail_text: detailLabel });
                                    this.emitToPlatform('message', { author, text: memberDetails?.userCommentary || detailLabel, color: '#00FFCC', isHighlight: true, meta: { type: 'member_milestone', detail: memberDetails?.memberLevelName || 'Soutien' } });
                                    break;
                                }
                                case 'membershipGiftingEvent': {
                                    const giftDetails = item.snippet.membershipGiftingDetails;
                                    const count = giftDetails?.giftMembershipsCount || 1;
                                    const levelLabel = giftDetails?.giftMembershipsLevelName || 'Soutien';
                                    const giftText = count > 1
                                        ? `A offert ${count} abonnements (${levelLabel}) !`
                                        : `A offert un abonnement (${levelLabel}) !`;
                                    this.emitToPlatform('event', { type: 'sub_gift', username: author, detail_text: giftText });
                                    this.emitToPlatform('message', { author, text: giftText, color: '#00FFCC', isHighlight: true, meta: { type: 'membership_gift', amount: `${count} offert${count > 1 ? 's' : ''}` } });
                                    break;
                                }
                                case 'textMessageEvent':
                                default:
                                    if (item.snippet.displayMessage) {
                                        this.emitToPlatform('message', { author, text: item.snippet.displayMessage, color: defaultColor });
                                    }
                                    break;
                            }
                        }
                    });

                    if (membersSet.size > 0) {
                        this.emitToPlatform('members', Array.from(membersSet));
                    }
                    const latestItem = data.items[data.items.length - 1];
                    this.lastMessageTimestamp = Math.max(
                        this.lastMessageTimestamp,
                        new Date(latestItem.snippet.publishedAt).getTime()
                    );
                }

                // 🧠 ALGORITHME D'ÉCONOMIE DE QUOTAS (10 000 Pts / Jour max)
                if (hasNewMessages) {
                    // Tchat actif : On suit les recommandations de Google mais sans JAMAIS descendre sous 8s
                    // (8s = 450 requêtes/heure = 2250 pts/heure)
                    nextPollDelay = Math.max(data.pollingIntervalMillis || 8000, 8000);
                } else {
                    // Tchat inactif : On écrase la recommandation Google pour passer en "Slow Mode" à 20s
                    // (20s = 180 requêtes/heure = 900 pts/heure)
                    nextPollDelay = 20000;
                }

                this.scanIntervalId = setTimeout(fetchMessages, nextPollDelay);

            } catch (error) {
                Logger.error("[YOUTUBE-EVENTS] Erreur lors de la récupération du flux :", error.message);
                const statusCode = error.code || error.status || error.response?.status;
                if (statusCode === 404 || statusCode === 403) {
                    if (statusCode === 404) this.api._clearCache?.();
                    this.stop();
                    return;
                }
                // Cooldown lourd pour punir les erreurs réseaux et soulager l'API
                this.scanIntervalId = setTimeout(fetchMessages, 25000);
            }
        };

        this.scanIntervalId = setTimeout(fetchMessages, 1000);
    }

    /**
     * ⚡ ENVOI : Poste un message sur le chat en direct YouTube
     */
    async sendChatMessage(text) {
        if (!this.activeLiveChatId) return false;
        try {
            const youtube = await this.api.getClient();
            const insertRes = await youtube.liveChatMessages.insert({
                part: 'snippet',
                requestBody: {
                    snippet: {
                        liveChatId: this.activeLiveChatId,
                        type: 'textMessageEvent',
                        textMessageDetails: { messageText: text }
                    }
                }
            });
            if (insertRes?.data?.id) {
                this.sentMessageIds.add(insertRes.data.id);
                if (this.sentMessageIds.size > 200) {
                    const oldest = this.sentMessageIds.values().next().value;
                    this.sentMessageIds.delete(oldest);
                }
            }
            return true;
        } catch (e) {
            Logger.error("[YOUTUBE-EVENTS] Échec envoi message :", e.message);
            return false;
        }
    }
}

module.exports = YouTubeEventManager;
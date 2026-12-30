const Logger = require('../../../core/utils/Logger');
const YouTubeQuotaGovernor = require('../quota/YouTubeQuotaGovernor');
const YouTubeApiClient = require('../api/YouTubeApiClient');

const LIVE_CHAT_FIELDS = 'nextPageToken,pollingIntervalMillis,items(id,snippet(publishedAt,type,displayMessage,superChatDetails,superStickerDetails,newSponsorDetails,memberMilestoneChatEventDetails,membershipGiftingDetails),authorDetails(displayName,isChatOwner))';

class YouTubeEventManager {
    constructor(config, authManager, apiClient, eventEmitterCallback) {
        this.config = config;
        this.auth = authManager;
        this.api = apiClient;
        this.emitToPlatform = eventEmitterCallback; 
        this.quotaGovernor = apiClient?.quotaGovernor || new YouTubeQuotaGovernor(null);
        this.targetHours = 9;

        this.scanIntervalId = null;
        this.liveCheckIntervalId = null; 
        this.lastPageToken = null;
        this.lastMessageTimestamp = 0;
        this.lastRealActivityAt = 0;
        this.sessionStartedAt = 0;
        this.isPollingActive = false;
        this.activeLiveChatId = null;
        this.announcedLiveChatId = null;
        this.sentMessageIds = new Set();
    }

    setTargetHours(hours) {
        this.targetHours = YouTubeQuotaGovernor.normalizeTargetHours(hours);
    }

    /**
     * Démarre l'écoute avec réinitialisation du backoff d'accroche
     */
    start() {
        this.isPollingActive = true;
        this.sessionStartedAt = this.sessionStartedAt || Date.now();
        this.api?._clearCache?.(true);
        this._checkLiveStatus();
        return true;
    }

    /**
     * Force immédiatement une nouvelle détection de direct ou de salle d'attente YouTube
     */
    async rescanNow() {
        this.api?._clearCache?.(true);
        if (!this.isPollingActive) {
            this.isPollingActive = true;
            this.sessionStartedAt = this.sessionStartedAt || Date.now();
        }
        await this._checkLiveStatus({ forceRefresh: true });
        const meta = typeof this.api?.getActiveBroadcastMeta === 'function'
            ? this.api.getActiveBroadcastMeta()
            : { liveChatId: this.activeLiveChatId, videoId: null, broadcastStatus: null };
        return {
            found: Boolean(this.activeLiveChatId),
            ...meta
        };
    }

    /**
     * Arrête proprement les boucles (Mise en sommeil On Air)
     */
    stop() {
        this.isPollingActive = false;
        this._clearAllTimers();
        this.lastPageToken = null;
        this.activeLiveChatId = null;
        this.announcedLiveChatId = null;
        this.sessionStartedAt = 0;
        Logger.info("[YOUTUBE-EVENTS] Services de scrutation et boucle de tchat mis en veille.");
    }

    /**
     * Destructeur réseau unifié (Arrêt propre ou reset forcé)
     */
    disconnect() {
        this.isPollingActive = false;
        this._clearAllTimers();
        this.lastPageToken = null;
        this.activeLiveChatId = null;
        this.announcedLiveChatId = null;
        this.sessionStartedAt = 0;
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
     * Interroge l'API YouTube pour trouver la diffusion ou salle d'attente active
     * @private
     */
    async _checkLiveStatus(options = {}) {
        if (!this.isPollingActive) return;

        if (this.quotaGovernor?.isHardLimitReached?.()) {
            Logger.warn("[YOUTUBE-EVENTS] Seuil de sécurité quota atteint : scrutation YouTube suspendue.");
            this.stop();
            return;
        }

        try {
            const liveChatId = typeof this.api.getActiveLiveChatId === 'function'
                ? await this.api.getActiveLiveChatId(options)
                : null;
            this.activeLiveChatId = liveChatId;
            const youtube = await this.api.getClient();

            if (liveChatId) {
                const meta = typeof this.api.getActiveBroadcastMeta === 'function'
                    ? this.api.getActiveBroadcastMeta()
                    : {};
                Logger.info(`[YOUTUBE-EVENTS] Connexion au Live Chat ID [${liveChatId}] (statut: ${meta.broadcastStatus || 'live'})`);

                if (this.announcedLiveChatId !== liveChatId && ['live', 'liveStarting', 'testing'].includes(meta.broadcastStatus || 'live')) {
                    this.announcedLiveChatId = liveChatId;
                    this.emitToPlatform('event', {
                        type: 'live_online',
                        username: 'Système',
                        detail_text: "Diffusion YouTube détectée et rattachée !"
                    });
                }

                this._startChatPolling(liveChatId, youtube);
            } else {
                const nextRetryMs = Math.max(15000, (this.api?.cacheExpiresAt || (Date.now() + 30000)) - Date.now());
                Logger.info(`[YOUTUBE-EVENTS] Aucun live ou pré-live actif. Nouvelle vérification dans ${Math.round(nextRetryMs / 1000)}s...`);
                this._planNextLiveCheck(nextRetryMs);
            }
        } catch (error) {
            Logger.error("[YOUTUBE-EVENTS] Exception sur la boucle passive :", error.message);
            if (YouTubeApiClient.isInvalidGrantError(error)) {
                await this.auth?.markAuthError?.(this.auth?.userId, 'invalid_grant');
                this.stop();
                return;
            }
            this._planNextLiveCheck(30000);
        }
    }

    /**
     * Planifie la prochaine vérification passive du statut du flux avec backoff progressif
     * @private
     */
    _planNextLiveCheck(delayMs = 30000) {
        if (!this.isPollingActive) return;
        
        if (this.liveCheckIntervalId) {
            clearTimeout(this.liveCheckIntervalId);
        }
        
        this.liveCheckIntervalId = setTimeout(() => this._checkLiveStatus(), Math.max(15000, delayMs));
    }

    /**
     * Scrutation récursive du tchat YouTube pilotée par le Quota Pacer (8–10h/jour)
     * @private
     */
    _startChatPolling(liveChatId, youtubeInstance) {
        this._clearAllTimers();

        const startNow = Date.now();
        this.lastMessageTimestamp = startNow;
        this.lastRealActivityAt = 0;
        this.sessionStartedAt = this.sessionStartedAt || startNow;
        this.lastPageToken = null;

        const fetchMessages = async () => {
            if (!this.isPollingActive) return;

            if (this.quotaGovernor?.isHardLimitReached?.()) {
                Logger.warn("[YOUTUBE-EVENTS] Quota journalier à 96 % : arrêt préventif du polling tchat.");
                this.stop();
                return;
            }

            try {
                const params = {
                    liveChatId: liveChatId,
                    part: 'snippet,authorDetails',
                    fields: LIVE_CHAT_FIELDS,
                    maxResults: 200
                };
                if (this.lastPageToken) params.pageToken = this.lastPageToken;

                const response = await youtubeInstance.liveChatMessages.list(params);
                const nowMs = Date.now();
                await this.quotaGovernor?.recordCall?.('liveChatMessages.list', 5, nowMs);

                const data = response.data || {};
                this.lastPageToken = data.nextPageToken;

                let newMessagesCount = 0;
                let chatEnded = false;

                if (data.items && data.items.length > 0) {
                    const membersSet = new Set();
                    const ACTIVE_MEMBER_WINDOW_MS = 5 * 60 * 1000;

                    data.items.forEach(item => {
                        if (item.snippet?.type === 'chatEndedEvent') {
                            chatEnded = true;
                            return;
                        }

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
                            newMessagesCount += 1;
                            this.lastRealActivityAt = nowMs;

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
                    if (latestItem?.snippet?.publishedAt) {
                        this.lastMessageTimestamp = Math.max(
                            this.lastMessageTimestamp,
                            new Date(latestItem.snippet.publishedAt).getTime()
                        );
                    }
                }

                if (chatEnded) {
                    Logger.info("[YOUTUBE-EVENTS] ⚫ Événement chatEndedEvent reçu : fin du direct YouTube.");
                    this.api?._clearCache?.(true);
                    this.stop();
                    this.emitToPlatform('event', {
                        type: 'live_offline',
                        username: 'Système',
                        detail_text: "Fin de la diffusion YouTube."
                    });
                    return;
                }

                // 🧠 QUOTA PACER (4 vitesses + régulation dynamique pour 8 à 10h de direct / jour)
                const silenceDurationMs = this.lastRealActivityAt > 0
                    ? (nowMs - this.lastRealActivityAt)
                    : (nowMs - this.sessionStartedAt);
                const sessionElapsedMs = nowMs - this.sessionStartedAt;

                const { delayMs } = this.quotaGovernor.computeNextPollDelay({
                    newMessagesCount,
                    silenceDurationMs,
                    apiSuggestedMs: Number(data.pollingIntervalMillis) || 0,
                    targetHours: this.targetHours,
                    sessionElapsedMs,
                    nowMs
                });

                if (delayMs === null) {
                    Logger.warn("[YOUTUBE-EVENTS] Seuil maximal de sécurité quota atteint : mise en veille.");
                    this.stop();
                    return;
                }

                this.scanIntervalId = setTimeout(fetchMessages, delayMs);

            } catch (error) {
                Logger.error("[YOUTUBE-EVENTS] Erreur lors de la récupération du flux :", error.message);
                const statusCode = error.code || error.status || error.response?.status;
                const reason = error.errors?.[0]?.reason || error.response?.data?.error?.errors?.[0]?.reason || '';

                if (YouTubeApiClient.isInvalidGrantError(error)) {
                    await this.auth?.markAuthError?.(this.auth?.userId, 'invalid_grant');
                    this.stop();
                    return;
                }

                if (statusCode === 404 || statusCode === 403) {
                    this.api?._clearCache?.(true);
                    this.stop();
                    if (reason === 'liveChatEnded' || statusCode === 404) {
                        this.emitToPlatform('event', {
                            type: 'live_offline',
                            username: 'Système',
                            detail_text: "Fin de la diffusion YouTube."
                        });
                    }
                    return;
                }
                // Cooldown lourd pour absorber les coupures réseau sans gaspiller le quota
                this.scanIntervalId = setTimeout(fetchMessages, 30000);
            }
        };

        this.scanIntervalId = setTimeout(fetchMessages, 1000);
    }

    /**
     * ⚡ ENVOI : Poste un message sur le chat en direct YouTube (20 unités)
     */
    async sendChatMessage(text) {
        if (!this.activeLiveChatId) return false;
        if (this.quotaGovernor?.isHardLimitReached?.()) {
            Logger.warn("[YOUTUBE-EVENTS] Envoi bloqué : réserve de sécurité du quota YouTube atteinte.");
            return false;
        }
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
            await this.quotaGovernor?.recordCall?.('liveChatMessages.insert', 20);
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
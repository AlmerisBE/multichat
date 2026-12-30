const { google } = require('googleapis');
const Logger = require('../../../core/utils/Logger');
const YouTubeQuotaGovernor = require('../quota/YouTubeQuotaGovernor');

// Backoff progressif au démarrage d'un direct (évite 5 min d'attente si Twitch démarre 15s avant YouTube)
const STARTUP_MISS_TTLS_MS = [15000, 30000, 60000, 5 * 60 * 1000];
const ACTIVE_CACHE_TTL_MS = 5 * 60 * 1000;
const ERROR_CACHE_TTL_MS = 5 * 60 * 1000;
const UPCOMING_PAST_WINDOW_MS = 6 * 3600 * 1000;
const UPCOMING_FUTURE_WINDOW_MS = 3 * 3600 * 1000;

class YouTubeApiClient {
    constructor(userId, oauthManager) {
        this.userId = userId;
        this.oauthManager = oauthManager;
        this.youtube = null;
        this.quotaGovernor = oauthManager?.quotaGovernor || YouTubeQuotaGovernor.getShared(oauthManager?.context?.db);

        this.cachedVideoId = null;
        this.cachedLiveChatId = null;
        this.cachedBroadcastStatus = null;
        this.cacheTimestamp = 0;
        this.cacheExpiresAt = 0;
        this.consecutiveMisses = 0;
        this.CACHE_DURATION = ACTIVE_CACHE_TTL_MS;
    }

    static isInvalidGrantError(err) {
        if (!err) return false;
        const msg = String(err.message || err.response?.data?.error || err.response?.data?.error_description || '').toLowerCase();
        const status = err.code || err.status || err.response?.status;
        return msg.includes('invalid_grant')
            || msg.includes('token has been expired or revoked')
            || status === 401;
    }

    static isQuotaExceededError(err) {
        if (!err) return false;
        const reason = err.errors?.[0]?.reason || err.response?.data?.error?.errors?.[0]?.reason || '';
        const msg = String(err.message || '').toLowerCase();
        return reason === 'quotaExceeded' || reason === 'dailyLimitExceeded' || msg.includes('quota');
    }

    /**
     * Sélectionne la meilleure diffusion YouTube disposant d'un tchat actif :
     * 1. En direct ('live' / 'liveStarting')
     * 2. En test d'encodage ('testing')
     * 3. Salle d'attente / pré-live programmé proche ('ready' / 'created' dans [-6h, +3h] ou flux persistant)
     */
    static selectBestBroadcast(items, nowMs = Date.now()) {
        if (!Array.isArray(items) || items.length === 0) return null;

        const candidates = [];
        for (const item of items) {
            if (!item || !item.id) continue;
            const status = item.status?.lifeCycleStatus || 'live';
            if (status === 'complete' || status === 'revoked') continue;

            const liveChatId = item.snippet?.liveChatId || null;
            let rank = 99;
            let timeDistance = 0;

            if (status === 'live' || status === 'liveStarting') {
                rank = 1;
            } else if (status === 'testing') {
                rank = 2;
            } else if (status === 'ready' || status === 'created') {
                if (!liveChatId) continue;
                const scheduledIso = item.snippet?.scheduledStartTime;
                if (scheduledIso) {
                    const scheduledMs = new Date(scheduledIso).getTime();
                    if (Number.isFinite(scheduledMs)) {
                        const delta = scheduledMs - nowMs;
                        if (delta < -UPCOMING_PAST_WINDOW_MS || delta > UPCOMING_FUTURE_WINDOW_MS) {
                            continue;
                        }
                        timeDistance = Math.abs(delta);
                    }
                }
                rank = 3;
            } else {
                continue;
            }

            candidates.push({ item, rank, timeDistance, status, liveChatId });
        }

        if (candidates.length === 0) return null;
        candidates.sort((a, b) => (a.rank - b.rank) || (a.timeDistance - b.timeDistance));
        return candidates[0];
    }

    async getClient(options = {}) {
        const allowPaused = Boolean(options && options.allowPaused);
        if (!this.oauthManager.oauth2Client || !this.oauthManager.tokens) {
            await this.oauthManager.loadUserCredentials(this.userId);
        }
        if (allowPaused && (!this.oauthManager.oauth2Client || !this.oauthManager.tokens) && typeof this.oauthManager.loadAnyCredentials === 'function') {
            await this.oauthManager.loadAnyCredentials(this.userId);
        }
        if (!this.oauthManager.oauth2Client || !this.oauthManager.tokens) {
            throw new Error("Client YouTube non authentifié");
        }
        if (!this.youtube) {
            this.youtube = google.youtube({ version: 'v3', auth: this.oauthManager.oauth2Client });
        }
        return this.youtube;
    }

    async getActiveLiveChatId(options = {}) {
        const forceRefresh = Boolean(options && options.forceRefresh);
        const now = Date.now();

        if (forceRefresh) {
            this._clearCache();
        } else if (this.cacheTimestamp > 0 && now < this.cacheExpiresAt) {
            return this.cachedLiveChatId;
        }

        if (this.quotaGovernor?.isHardLimitReached?.(now)) {
            Logger.warn("[YOUTUBE-API] Seuil de sécurité du quota journalier atteint : mise en pause de la détection.");
            this.cacheTimestamp = now;
            this.cacheExpiresAt = now + ERROR_CACHE_TTL_MS;
            return null;
        }

        try {
            const youtube = await this.getClient();
            Logger.info("[YOUTUBE-API] Résolution de la diffusion ou salle d'attente YouTube (1 unité)...");

            const broadcastRes = await youtube.liveBroadcasts.list({
                part: 'id,snippet,status',
                mine: true,
                maxResults: 15
            });
            await this.quotaGovernor?.recordCall?.('liveBroadcasts.list', 1, now);

            const best = YouTubeApiClient.selectBestBroadcast(broadcastRes?.data?.items, now);
            if (!best) {
                const missIdx = Math.min(this.consecutiveMisses, STARTUP_MISS_TTLS_MS.length - 1);
                const ttl = STARTUP_MISS_TTLS_MS[missIdx];
                this.consecutiveMisses += 1;
                this.cachedVideoId = null;
                this.cachedLiveChatId = null;
                this.cachedBroadcastStatus = null;
                this.cacheTimestamp = now;
                this.cacheExpiresAt = now + ttl;
                return null;
            }

            this.consecutiveMisses = 0;
            this.cachedVideoId = best.item.id;
            this.cachedBroadcastStatus = best.status;
            let liveChatId = best.liveChatId;

            // Repli de compatibilité uniquement si snippet.liveChatId est absent de la réponse
            if (!liveChatId && youtube.videos && typeof youtube.videos.list === 'function') {
                const videoRes = await youtube.videos.list({
                    part: 'liveStreamingDetails',
                    id: this.cachedVideoId
                });
                await this.quotaGovernor?.recordCall?.('videos.list', 1, now);
                liveChatId = videoRes.data?.items?.[0]?.liveStreamingDetails?.activeLiveChatId || null;
            }

            this.cachedLiveChatId = liveChatId || null;
            this.cacheTimestamp = now;
            this.cacheExpiresAt = now + (this.cachedLiveChatId ? ACTIVE_CACHE_TTL_MS : STARTUP_MISS_TTLS_MS[0]);

            return this.cachedLiveChatId;
        } catch (e) {
            Logger.error("[YOUTUBE-API] Erreur lors de la résolution du LiveChat ID :", e.message);
            if (YouTubeApiClient.isInvalidGrantError(e)) {
                await this.oauthManager?.markAuthError?.(this.userId, 'invalid_grant');
            }
            this.cacheTimestamp = now;
            this.cacheExpiresAt = now + ERROR_CACHE_TTL_MS;
            return null;
        }
    }

    /**
     * Lecture à 0 quota de l'ID vidéo déjà résolu par la boucle de direct
     */
    peekActiveVideoId() {
        return this.cachedVideoId || null;
    }

    getActiveBroadcastMeta() {
        return {
            videoId: this.cachedVideoId,
            liveChatId: this.cachedLiveChatId,
            broadcastStatus: this.cachedBroadcastStatus
        };
    }

    async getActiveVideoId() {
        if (!this.cachedVideoId) {
            await this.getActiveLiveChatId();
        }
        return this.cachedVideoId;
    }

    _clearCache(resetMisses = true) {
        this.cachedVideoId = null;
        this.cachedLiveChatId = null;
        this.cachedBroadcastStatus = null;
        this.cacheTimestamp = 0;
        this.cacheExpiresAt = 0;
        if (resetMisses) {
            this.consecutiveMisses = 0;
        }
    }
}
module.exports = YouTubeApiClient;
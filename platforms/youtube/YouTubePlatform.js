const BasePlatform = require('../../core/platforms/BasePlatform');
const YouTubeOAuthManager = require('./oauth/YouTubeOAuthManager');
const YouTubeEventManager = require('./events/YouTubeEventManager');
const YouTubeAnalyticsManager = require('./analytics/YouTubeAnalyticsManager');
const Logger = require('../../core/utils/Logger');
const YouTubeApiClient = require('./api/YouTubeApiClient');
const YouTubeQuotaGovernor = require('./quota/YouTubeQuotaGovernor');

class YouTubePlatform extends BasePlatform {
    constructor(config, context, userId = null) {
        super('youtube', config, context, userId);

        this.oauthManager = new YouTubeOAuthManager(config, this.context, this.userId);
        this.apiClient = new YouTubeApiClient(this.userId, this.oauthManager);
        this.eventManager = new YouTubeEventManager(config, this.oauthManager, this.apiClient, (type, payload) => this._handleSubManagerEvents(type, payload));
        this.analyticsManager = new YouTubeAnalyticsManager(this.userId, this.apiClient);
        
        this.router = this.oauthManager.router;

        // ⚡ RELAIS VITAL : On fait remonter les événements OAuth vers le PlatformManager
        this.oauthManager.on('oauth_success', (id) => this.emit('oauth_success', id));
        this.oauthManager.on('oauth_force_disconnect', (id) => this.emit('oauth_force_disconnect', id));

        // Caches mémoire pour éviter le spam OBS Studio et économiser les quotas
        this.mediaCache = new Map();
        this.handleCache = new Map();

        if (this.userId && this.context?.eventBus) {
            this._manualWakeListener = () => {
                if (this._liveEnabled !== false && this.isOnAir) {
                    this.eventManager.rescanNow().catch((err) => Logger.warn('[YOUTUBE] Échec rescan manuel :', err.message));
                }
            };
            this.context.eventBus.on('manualOnAirWake', this._manualWakeListener, this.userId);
        }
    }

    async init() {
        return await this.oauthManager.init();
    }

    /**
     * 👤 Pont multi-utilisateur : Relaye l'ID de session et charge le profil Quota Pacer
     */
    async loadUserCredentials(userId) {
        this.userId = userId;
        const ok = await this.oauthManager.loadUserCredentials(userId);
        await this._loadQuotaSettings(userId);
        return ok;
    }

    async loadMediaCredentials(userId) {
        this.userId = userId;
        const ok = await this.oauthManager.loadAnyCredentials(userId);
        await this._loadQuotaSettings(userId);
        return ok;
    }

    async _loadQuotaSettings(userId) {
        try {
            const settings = await this.oauthManager.platformRepo?.getPlatformSettings?.(userId, 'youtube');
            if (settings && settings.targetHours) {
                this.setTargetHours(settings.targetHours);
            }
        } catch (_) {}
    }

    setTargetHours(hours) {
        const normalized = YouTubeQuotaGovernor.normalizeTargetHours(hours);
        this.eventManager.setTargetHours(normalized);
        return normalized;
    }

    async rescanLive() {
        if (this._liveEnabled === false) {
            return { found: false, paused: true };
        }
        return await this.eventManager.rescanNow();
    }

    connect() {
        if (this._liveEnabled === false) {
            Logger.info(`[YOUTUBE] Directs en pause — module en veille (Shorts Régie OBS maintenus).`);
            return;
        }
        Logger.info(`[YOUTUBE] Module initialisé et parqué en attente d'un signal de mise en direct (On Air).`);
    }

    /**
     * Intercepte le réveil On Air déclenché par le serveur
     */
    _startLiveServices() {
        if (this._liveEnabled === false) return false;
        return this.eventManager.start();
    }

    /**
     * Intercepte l'extinction Off Air déclenchée par le serveur
     */
    _stopLiveServices() {
        this.eventManager.stop();
    }

    /**
     * Mise en pause à chaud des directs sans purger le cache Shorts de la Régie OBS
     */
    disconnectLive() {
        this.isOnAir = false;
        this.eventManager.stop();
    }

    /**
     * Extinction forcée et nettoyage manuel (Ex: Arrêt du serveur / purge de jetons)
     */
    disconnect() {
        this._stopLiveServices();
        this.eventManager.disconnect();
        this.mediaCache.clear();
        Logger.info("[YOUTUBE] Module explicitement déconnecté et timers purgés.");
    }

    destroy() {
        if (this.userId && this.context?.eventBus && this._manualWakeListener) {
            this.context.eventBus.off('manualOnAirWake', this._manualWakeListener, this.userId);
        }
        super.destroy();
    }

    async sendMessage(text) {
        if (this._liveEnabled === false) return false;
        return await this.eventManager.sendChatMessage(text);
    }

    /**
     * @private
     */
    _handleSubManagerEvents(type, payload) {
        if (this._liveEnabled === false) return;
        switch (type) {
            case 'message':
                this.emitMessage(payload.author, payload.text, payload.color, {
                    isHighlight: payload.isHighlight,
                    meta: payload.meta,
                    id: payload.id
                });
                break;
            case 'members':
                this.emitMemberList(payload);
                break;
            case 'event':
                this.emitEvent(payload.type, payload.username, payload.detail_text);
                break;
            case 'rollback':
                this.emitRollback();
                break;
        }
    }

    async getMetrics() {
        if (this._liveEnabled === false) return null;
        return await this.analyticsManager.getMetrics();
    }

    static parseIsoDurationSeconds(iso) {
        if (!iso || typeof iso !== 'string') return 0;
        if (iso === 'P0D' || iso === 'PT0S') return 0;
        const m = iso.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
        if (!m) return 0;
        const days = parseInt(m[1] || '0', 10);
        const hours = parseInt(m[2] || '0', 10);
        const minutes = parseInt(m[3] || '0', 10);
        const seconds = parseInt(m[4] || '0', 10);
        return (days * 86400) + (hours * 3600) + (minutes * 60) + seconds;
    }

    static normalizePlaylistInput(rawInput) {
        if (!rawInput || typeof rawInput !== 'string') return '';
        const trimmed = rawInput.trim();
        if (!trimmed) return '';

        // 1. URL YouTube complète (playlist ?list=, chaîne /channel/UC.../shorts, @handle/shorts, ou Short individuel /shorts/ID)
        if (/^https?:\/\//i.test(trimmed) || trimmed.toLowerCase().includes('youtube.com/') || trimmed.toLowerCase().includes('youtu.be/')) {
            try {
                const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
                const u = new URL(withProto);
                const listParam = u.searchParams.get('list');
                if (listParam && /^[A-Za-z0-9_-]{10,64}$/.test(listParam)) {
                    return listParam;
                }
                const parts = u.pathname.split('/').filter(Boolean);
                if (parts[0] === 'channel' && parts[1] && /^UC[A-Za-z0-9_-]{20,}$/.test(parts[1])) {
                    const suffix = parts[1].slice(2);
                    return parts[2]?.toLowerCase() === 'videos' ? `UU${suffix}` : `UUSH${suffix}`;
                }
                if (parts[0] && parts[0].startsWith('@')) {
                    const handle = parts[0];
                    const wantsShorts = !parts[1] || parts[1].toLowerCase() === 'shorts';
                    return wantsShorts ? `HANDLE_SHORTS:${handle}` : `HANDLE_UPLOADS:${handle}`;
                }
                if (parts[0] === 'shorts' && parts[1] && /^[A-Za-z0-9_-]{11}$/.test(parts[1])) {
                    return `SINGLE_VIDEO:${parts[1]}`;
                }
            } catch (_) {}
        }

        // 2. @handle direct -> flux de Shorts de la chaîne
        if (trimmed.startsWith('@') && /^@[A-Za-z0-9_.-]{2,40}$/.test(trimmed)) {
            return `HANDLE_SHORTS:${trimmed}`;
        }

        // 3. ID de chaîne UC... direct -> converti automatiquement en playlist système de Shorts UUSH...
        if (/^UC[A-Za-z0-9_-]{20,}$/.test(trimmed)) {
            return `UUSH${trimmed.slice(2)}`;
        }

        // 4. ID de playlist standard (PL..., UU..., UUSH..., FL..., LL..., OL...)
        const cleanId = trimmed.split(/[?&#]/)[0].trim();
        return /^[A-Za-z0-9_-]{10,64}$/.test(cleanId) ? cleanId : '';
    }

    async _resolvePlaylistTarget(youtube, normalizedTarget) {
        if (!normalizedTarget.startsWith('HANDLE_')) return normalizedTarget;
        const [mode, handle] = normalizedTarget.split(':');
        const handleKey = handle.toLowerCase();
        const now = Date.now();

        if (this.handleCache.has(handleKey)) {
            const cached = this.handleCache.get(handleKey);
            if (now - cached.timestamp < 24 * 3600 * 1000) {
                const suffix = cached.channelId.slice(2);
                return mode === 'HANDLE_UPLOADS' ? `UU${suffix}` : `UUSH${suffix}`;
            }
        }

        if (!youtube.channels || typeof youtube.channels.list !== 'function') return '';
        const chRes = await youtube.channels.list({
            part: 'id',
            forHandle: handle
        });
        await this.apiClient.quotaGovernor?.recordCall?.('channels.list', 1, now);
        const channelId = chRes.data?.items?.[0]?.id;
        if (!channelId || !channelId.startsWith('UC')) return '';
        this.handleCache.set(handleKey, { channelId, timestamp: now });
        const suffix = channelId.slice(2);
        return mode === 'HANDLE_UPLOADS' ? `UU${suffix}` : `UUSH${suffix}`;
    }

    /**
     * ⚡ DÉLÉGATION : Extraction des vidéos & Shorts YouTube (reste active pour la Régie OBS même si les directs sont en pause)
     */
    async getMedia(playerConfig) {
        const normalizedTarget = YouTubePlatform.normalizePlaylistInput(playerConfig?.youtube_playlist_id);
        if (!normalizedTarget) return [];

        const now = Date.now();
        if (this.mediaCache.has(normalizedTarget)) {
            const cached = this.mediaCache.get(normalizedTarget);
            if (now - cached.timestamp < 15 * 60 * 1000) {
                return cached.data;
            }
            this.mediaCache.delete(normalizedTarget);
        }

        try {
            const youtube = await this.apiClient.getClient({ allowPaused: true });

            let rawVideoIds = [];
            if (normalizedTarget.startsWith('SINGLE_VIDEO:')) {
                rawVideoIds = [normalizedTarget.slice('SINGLE_VIDEO:'.length)];
            } else {
                const playlistId = await this._resolvePlaylistTarget(youtube, normalizedTarget);
                if (!playlistId) return [];

                const ytRes = await youtube.playlistItems.list({
                    part: 'contentDetails,status',
                    playlistId,
                    maxResults: 50
                });
                await this.apiClient.quotaGovernor?.recordCall?.('playlistItems.list', 1, now);

                if (Array.isArray(ytRes.data?.items)) {
                    rawVideoIds = ytRes.data.items
                        .filter((item) => !item.status || item.status.privacyStatus !== 'private')
                        .map((item) => item.contentDetails?.videoId)
                        .filter(Boolean);
                }
            }

            if (rawVideoIds.length === 0) return [];

            const uniqueIds = Array.from(new Set(rawVideoIds)).slice(0, 50);

            let result = [];
            if (youtube.videos && typeof youtube.videos.list === 'function') {
                const detailsRes = await youtube.videos.list({
                    part: 'contentDetails,status',
                    id: uniqueIds.join(',')
                });
                await this.apiClient.quotaGovernor?.recordCall?.('videos.list', 1, now);
                const validItems = detailsRes.data?.items || [];
                const byId = new Map();

                for (const v of validItems) {
                    const privacy = v.status?.privacyStatus;
                    const embeddable = v.status?.embeddable;
                    const durationSec = YouTubePlatform.parseIsoDurationSeconds(v.contentDetails?.duration);

                    if (privacy === 'private') continue;
                    if (embeddable === false) continue;
                    if (v.contentDetails?.duration && durationSec <= 0) continue;

                    byId.set(v.id, {
                        type: 'youtube',
                        id: v.id,
                        duration: durationSec > 0 ? durationSec : 60
                    });
                }

                result = uniqueIds.map((id) => byId.get(id)).filter(Boolean);
            } else {
                result = uniqueIds.map((id) => ({ type: 'youtube', id }));
            }

            this.mediaCache.set(normalizedTarget, { timestamp: now, data: result });
            return result;
        } catch (e) {
            Logger.error("[YOUTUBE] Erreur d'extraction média :", e.message);
        }
        return [];
    }

    getManifest() {
        return {
            id: this.name,
            displayName: 'YouTube Live',
            icon: 'bi-youtube',
            color: '#FF0000',
            stylesheetUrl: `/assets/youtube/css/youtube.css`
        };
    }
}

module.exports = YouTubePlatform;
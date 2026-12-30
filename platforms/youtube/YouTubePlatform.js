const BasePlatform = require('../../core/platforms/BasePlatform');
const YouTubeOAuthManager = require('./oauth/YouTubeOAuthManager');
const YouTubeEventManager = require('./events/YouTubeEventManager');
const YouTubeAnalyticsManager = require('./analytics/YouTubeAnalyticsManager');
const Logger = require('../../core/utils/Logger');
const YouTubeApiClient = require('./api/YouTubeApiClient');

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

        // Cache mémoire pour éviter le spam OBS Studio
        this.mediaCache = new Map();
    }

    async init() {
        return await this.oauthManager.init();
    }

    /**
     * 👤 Pont multi-utilisateur : Relaye l'ID de session vers le manager d'authentification Google
     */
    async loadUserCredentials(userId) {
        this.userId = userId;
        return await this.oauthManager.loadUserCredentials(userId);
    }

    connect() {
        Logger.info(`[YOUTUBE] Module initialisé et parqué en attente d'un signal de mise en direct (On Air).`);
    }

    /**
     * Intercepte le réveil On Air déclenché par le serveur
     */
    _startLiveServices() {
        return this.eventManager.start();
    }

    /**
     * Intercepte l'extinction Off Air déclenchée par le serveur
     */
    _stopLiveServices() {
        this.eventManager.stop();
    }

/**
     * Extinction forcée et nettoyage manuel (Ex: Arrêt du serveur / purge de jetons)
     */
    disconnect() {
        this._stopLiveServices();
        this.eventManager.disconnect(); // 🔌 Nettoie explicitement les pointeurs d'intervalles passifs
        Logger.info("[YOUTUBE] Module explicitement déconnecté et timers purgés.");
    }

    async sendMessage(text) {
        return await this.eventManager.sendChatMessage(text);
    }

    /**
     * @private
     */
    _handleSubManagerEvents(type, payload) {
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
                // /channel/UCxxxx[/shorts|/videos]
                if (parts[0] === 'channel' && parts[1] && /^UC[A-Za-z0-9_-]{20,}$/.test(parts[1])) {
                    const suffix = parts[1].slice(2);
                    return parts[2]?.toLowerCase() === 'videos' ? `UU${suffix}` : `UUSH${suffix}`;
                }
                // /@handle[/shorts]
                if (parts[0] && parts[0].startsWith('@')) {
                    const handle = parts[0];
                    const wantsShorts = !parts[1] || parts[1].toLowerCase() === 'shorts';
                    return wantsShorts ? `HANDLE_SHORTS:${handle}` : `HANDLE_UPLOADS:${handle}`;
                }
                // /shorts/VIDEO_ID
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
        const cleanId = trimmed.split(/[?&/#]/)[0].trim();
        return /^[A-Za-z0-9_-]{10,64}$/.test(cleanId) ? cleanId : '';
    }

    async _resolvePlaylistTarget(youtube, normalizedTarget) {
        if (!normalizedTarget.startsWith('HANDLE_')) return normalizedTarget;
        const [mode, handle] = normalizedTarget.split(':');
        if (!youtube.channels || typeof youtube.channels.list !== 'function') return '';
        const chRes = await youtube.channels.list({
            part: 'id',
            forHandle: handle
        });
        const channelId = chRes.data?.items?.[0]?.id;
        if (!channelId || !channelId.startsWith('UC')) return '';
        const suffix = channelId.slice(2);
        return mode === 'HANDLE_UPLOADS' ? `UU${suffix}` : `UUSH${suffix}`;
    }

    /**
     * ⚡ DÉLÉGATION : Extraction des vidéos & Shorts YouTube avec durées réelles et filtrage d'intégrabilité
     */
    async getMedia(playerConfig) {
        const normalizedTarget = YouTubePlatform.normalizePlaylistInput(playerConfig?.youtube_playlist_id);
        if (!normalizedTarget) return [];

        // ⚡ OPTIMISATION QUOTA : Cache de 15 minutes pour éviter de requêter YouTube à chaque changement de scène OBS
        const now = Date.now();
        if (this.mediaCache.has(normalizedTarget)) {
            const cached = this.mediaCache.get(normalizedTarget);
            if (now - cached.timestamp < 15 * 60 * 1000) {
                return cached.data;
            }
            this.mediaCache.delete(normalizedTarget);
        }

        try {
            const youtube = await this.apiClient.getClient();

            // Cas d'un Short/vidéo unique collé directement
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

                if (Array.isArray(ytRes.data?.items)) {
                    rawVideoIds = ytRes.data.items
                        .filter((item) => !item.status || item.status.privacyStatus !== 'private')
                        .map((item) => item.contentDetails?.videoId)
                        .filter(Boolean);
                }
            }

            if (rawVideoIds.length === 0) return [];

            // Déduplication tout en préservant l'ordre
            const uniqueIds = Array.from(new Set(rawVideoIds)).slice(0, 50);

            let result = [];
            if (youtube.videos && typeof youtube.videos.list === 'function') {
                const detailsRes = await youtube.videos.list({
                    part: 'contentDetails,status',
                    id: uniqueIds.join(',')
                });
                const validItems = detailsRes.data?.items || [];
                const byId = new Map();

                for (const v of validItems) {
                    const privacy = v.status?.privacyStatus;
                    const embeddable = v.status?.embeddable;
                    const durationSec = YouTubePlatform.parseIsoDurationSeconds(v.contentDetails?.duration);

                    if (privacy === 'private') continue;
                    if (embeddable === false) continue;
                    // P0D / durée 0 correspond à un flux en direct ou une première non terminée
                    if (v.contentDetails?.duration && durationSec <= 0) continue;

                    byId.set(v.id, {
                        type: 'youtube',
                        id: v.id,
                        duration: durationSec > 0 ? durationSec : 60
                    });
                }

                result = uniqueIds.map((id) => byId.get(id)).filter(Boolean);
            } else {
                // Rétrocompatibilité si le client mocké n'expose pas videos.list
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
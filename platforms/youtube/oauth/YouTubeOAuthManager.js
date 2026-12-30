const BaseOAuthPlatform = require('../../../core/oauth/BaseOAuthPlatform');
const { google } = require('googleapis');
const Logger = require('../../../core/utils/Logger');
const YouTubeQuotaGovernor = require('../quota/YouTubeQuotaGovernor');

class YouTubeOAuthManager extends BaseOAuthPlatform {
    constructor(config, context, userId = null) {
        super('youtube', config, context, {
            clientId: process.env.YOUTUBE_CLIENT_ID,
            clientSecret: process.env.YOUTUBE_CLIENT_SECRET,
            redirectUri: process.env.YOUTUBE_REDIRECT_URI,
            authEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
            tokenEndpoint: 'https://oauth2.googleapis.com/token',
            requireState: true
        }, userId);

        this.quotaGovernor = YouTubeQuotaGovernor.getShared(context?.db);
        this.oauth2Client = google.auth?.OAuth2
            ? new google.auth.OAuth2(this.clientId, this.clientSecret, this.redirectUri)
            : null;
        this._setupTokenRefreshListener();
    }

    /**
     * Surcharge parent : On applique simplement les credentials chargés si existants
     * @private
     */
    _applyCredentials() {
        if (this.oauth2Client && this.tokens) {
            this.oauth2Client.setCredentials(this.tokens);
        }
    }

    /**
     * Isoler l'écouteur de rafraîchissement automatique de Google
     * @private
     */
    _setupTokenRefreshListener() {
        if (!this.oauth2Client || typeof this.oauth2Client.on !== 'function') return;
        this.oauth2Client.on('tokens', async (newTokens) => {
            Logger.info("[YOUTUBE-OAUTH] 🔄 Un nouveau jeton d'accès a été généré automatiquement par Google.");
            this.tokens = { ...(this.tokens || {}), ...newTokens };

            if (!this.userId) {
                Logger.warn("[YOUTUBE-OAUTH] Rafraîchissement ignoré : aucun userId rattaché à cette instance.");
                return;
            }

            try {
                await this.platformRepo.saveTokens(this.userId, 'youtube', this.tokens, { preserveEnabled: true });
                Logger.info(`[YOUTUBE-OAUTH] 💾 Nouveau jeton sauvegardé avec succès pour l'utilisateur ${this.userId}.`);
            } catch (err) {
                Logger.error("[YOUTUBE-OAUTH] Échec de la sauvegarde du jeton rafraîchi :", err.message);
            }
        });
    }

    getAuthUrl(state = null) {
        if (!this.oauth2Client) return null;
        const authParams = {
            access_type: 'offline',
            prompt: 'consent',
            include_granted_scopes: true,
            scope: [
                'https://www.googleapis.com/auth/youtube.readonly',
                'https://www.googleapis.com/auth/youtube.force-ssl'
            ]
        };
        if (state) authParams.state = state;
        return this.oauth2Client.generateAuthUrl(authParams);
    }

    /**
     * Échange le code Google contre les jetons définitifs avec client OAuth2 éphémère isolé,
     * conservation du refresh_token existant et résolution de l'identité de la chaîne YouTube.
     */
    async handleCallback(code, userId) {
        if (!code || !userId) return false;
        try {
            const callbackClient = google.auth?.OAuth2
                ? new google.auth.OAuth2(this.clientId, this.clientSecret, this.redirectUri)
                : this.oauth2Client;

            const { tokens } = await callbackClient.getToken(code);
            const existing = typeof this.platformRepo.getStoredTokens === 'function'
                ? await this.platformRepo.getStoredTokens(userId, 'youtube')
                : await this.platformRepo.getTokens(userId, 'youtube');

            const mergedTokens = { ...(tokens || {}) };
            callbackClient.setCredentials(mergedTokens);

            // Résolution de l'identité de la chaîne YouTube liée (1 unité de quota)
            try {
                if (typeof google.youtube === 'function') {
                    const yt = google.youtube({ version: 'v3', auth: callbackClient });
                    if (yt?.channels?.list) {
                        const chRes = await yt.channels.list({ part: 'id,snippet', mine: true });
                        await this.quotaGovernor?.recordCall?.('channels.list');
                        const ch = chRes?.data?.items?.[0];
                        if (ch) {
                            mergedTokens.channel_id = ch.id;
                            mergedTokens.channel_title = ch.snippet?.title || null;
                            mergedTokens.custom_url = ch.snippet?.customUrl || null;
                        }
                    }
                }
            } catch (chErr) {
                Logger.warn("[YOUTUBE-OAUTH] Impossible de lire le profil de la chaîne YouTube :", chErr.message);
            }

            // Conservation préventive du refresh_token si Google ne l'a pas renvoyé pour la même chaîne
            const sameOrUnknownChannel = !existing?.channel_id
                || !mergedTokens.channel_id
                || existing.channel_id === mergedTokens.channel_id;
            if (!mergedTokens.refresh_token && existing?.refresh_token && sameOrUnknownChannel) {
                mergedTokens.refresh_token = existing.refresh_token;
            }
            if (!mergedTokens.channel_id && existing?.channel_id && sameOrUnknownChannel) {
                mergedTokens.channel_id = existing.channel_id;
                mergedTokens.channel_title = mergedTokens.channel_title || existing.channel_title || null;
                mergedTokens.custom_url = mergedTokens.custom_url || existing.custom_url || null;
            }

            if (this.userId !== null && this.userId === userId) {
                this.tokens = mergedTokens;
                this._applyCredentials();
            }

            await this.platformRepo.saveTokens(userId, 'youtube', mergedTokens);
            Logger.info(`[YOUTUBE-OAUTH] ✅ Authentification Google OAuth validée pour l'utilisateur ${userId}`);
            return true;
        } catch (error) {
            Logger.error("[YOUTUBE-OAUTH] Échec de l'échange du code d'accès Google :", error.message);
            return false;
        }
    }

    connect() { }
}

module.exports = YouTubeOAuthManager;
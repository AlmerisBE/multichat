const BaseOAuthPlatform = require('../../../core/oauth/BaseOAuthPlatform');
const { google } = require('googleapis');
const Logger = require('../../../core/utils/Logger');

class YouTubeOAuthManager extends BaseOAuthPlatform {
    constructor(config, context, userId = null) {
        super('youtube', config, context, {
            clientId: process.env.YOUTUBE_CLIENT_ID,
            clientSecret: process.env.YOUTUBE_CLIENT_SECRET,
            redirectUri: process.env.YOUTUBE_REDIRECT_URI,
            authEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
            tokenEndpoint: 'https://oauth2.googleapis.com/token'
        }, userId);
        // Le client Google est instancié immédiatement au boot du serveur
        this.oauth2Client = new google.auth.OAuth2(this.clientId, this.clientSecret, this.redirectUri);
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
        this.oauth2Client.on('tokens', async (newTokens) => {
            Logger.info("[YOUTUBE-OAUTH] 🔄 Un nouveau jeton d'accès a été généré automatiquement par Google.");
            this.tokens = { ...this.tokens, ...newTokens };

            if (!this.userId) {
                Logger.warn("[YOUTUBE-OAUTH] Rafraîchissement ignoré : aucun userId rattaché à cette instance.");
                return;
            }

            try {
                await this.platformRepo.saveTokens(this.userId, 'youtube', this.tokens);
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
            scope: [
                'https://www.googleapis.com/auth/youtube.readonly',
                'https://www.googleapis.com/auth/youtube.force-ssl'
            ]
        };
        if (state) authParams.state = state;
        return this.oauth2Client.generateAuthUrl(authParams);
    }

    /**
     * Échange le code Google contre les jetons définitifs
     */
    async handleCallback(code, userId) {
        try {
            this.userId = userId;
            const { tokens } = await this.oauth2Client.getToken(code);
            this.tokens = tokens;
            this.oauth2Client.setCredentials(tokens);

            // ⚡ CORRECTION : Utilisation du dépôt
            await this.platformRepo.saveTokens(userId, 'youtube', tokens);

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
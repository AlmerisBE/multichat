const BaseOAuthPlatform = require('../../../core/oauth/BaseOAuthPlatform');
const { google } = require('googleapis');
const Logger = require('../../../core/utils/Logger');

class YouTubeOAuthManager extends BaseOAuthPlatform {
    constructor(config) {
        super('youtube', config, {
            clientId: process.env.YOUTUBE_CLIENT_ID,
            clientSecret: process.env.YOUTUBE_CLIENT_SECRET,
            redirectUri: 'https://multichat.home.almeris.net/auth/youtube/callback',
            authEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
            tokenEndpoint: 'https://oauth2.googleapis.com/token'
        });
        
        // ⚡ RÉSOLU : Le client Google est instancié immédiatement au boot du serveur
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
            
            try {
                // Note : Pour le multi-utilisateur global, il faudra lier l'ID utilisateur ici.
                // Par défaut, on met à jour les tokens de la session active.
                const db = require('../../../core/database/DatabaseManager');
                await db.saveTokens(1, 'youtube', this.tokens);
                Logger.info("[YOUTUBE-OAUTH] 💾 Nouveau jeton sauvegardé avec succès en base SQLite.");
            } catch (err) {
                Logger.error("[YOUTUBE-OAUTH] Échec de la sauvegarde du jeton rafraîchi :", err.message);
            }
        });
    }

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
     * Échange le code Google contre les jetons définitifs
     */
    async handleCallback(code, userId) {
        try {
            const { tokens } = await this.oauth2Client.getToken(code);
            this.tokens = tokens;
            this.oauth2Client.setCredentials(tokens);

            const db = require('../../../core/database/DatabaseManager');
            // 🔒 RECTIFIÉ : Liaison étanche avec l'ID utilisateur
            await db.saveTokens(userId, 'youtube', tokens);
            
            Logger.info(`[YOUTUBE-OAUTH] ✅ Authentification Google OAuth validée pour l'utilisateur ${userId}`);
            return true;
        } catch (error) {
            Logger.error("[YOUTUBE-OAUTH] Échec de l'échange du code d'accès Google :", error.message);
            return false;
        }
    }

    connect() {}
}

module.exports = YouTubeOAuthManager;
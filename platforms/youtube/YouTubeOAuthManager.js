const BaseOAuthPlatform = require('../../core/BaseOAuthPlatform');
const { google } = require('googleapis');

class YouTubeOAuthManager extends BaseOAuthPlatform {
    constructor(config) {
        super('youtube', config, {
            clientId: process.env.YOUTUBE_CLIENT_ID,
            clientSecret: process.env.YOUTUBE_CLIENT_SECRET,
            redirectUri: 'https://multichat.home.almeris.net/auth/youtube/callback',
            authEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
            tokenEndpoint: 'https://oauth2.googleapis.com/token'
        });
        this.oauth2Client = null;
    }

/**
     * Surcharge de l'initialisation des identifiants Google SDK avec persistance automatique
     * @private
     */
    _applyCredentials() {
        this.oauth2Client = new google.auth.OAuth2(this.clientId, this.clientSecret, this.redirectUri);
        this.oauth2Client.setCredentials(this.tokens);

        // 🔄 INTERCEPTION DU RAFRAÎCHISSEMENT : Déclenché par Google quand le token expire
        this.oauth2Client.on('tokens', async (newTokens) => {
            console.log("[YOUTUBE-OAUTH] 🔄 Un nouveau jeton d'accès a été généré automatiquement par Google.");
            
            // Fusionner les nouveaux jetons avec les anciens pour conserver le refresh_token
            this.tokens = { ...this.tokens, ...newTokens };
            
            try {
                const db = require('../../core/DatabaseManager');
                await db.saveTokens('youtube', this.tokens);
                console.log("[YOUTUBE-OAUTH] 💾 Nouveau jeton sauvegardé avec succès en base SQLite.");
            } catch (err) {
                console.error("[YOUTUBE-OAUTH] Échec de la sauvegarde du jeton rafraîchi :", err.message);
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

    async handleCallback(code) {
        try {
            const { tokens } = await this.oauth2Client.getToken(code);
            this.tokens = tokens;
            this.oauth2Client.setCredentials(tokens);

            const db = require('../../core/DatabaseManager');
            await db.saveTokens('youtube', tokens);
            console.log("[YOUTUBE-OAUTH] Authentification Google OAuth validée et synchronisée.");
            return true;
        } catch (error) {
            console.error("[YOUTUBE-OAUTH] Échec de l'échange du code d'accès Google :", error.message);
            return false;
        }
    }

    connect() {}
}

module.exports = YouTubeOAuthManager;
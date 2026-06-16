const BaseOAuthPlatform = require('../../../core/oauth/BaseOAuthPlatform');
const axios = require('axios');
const Logger = require('../../../core/utils/Logger');

class TwitchOAuthManager extends BaseOAuthPlatform {
    constructor(config, context) {
        // Paramétrage de la couche d'authentification parente
        super('twitch', config, context, {
            clientId: process.env.TWITCH_CLIENT_ID,
            clientSecret: process.env.TWITCH_CLIENT_SECRET,
            redirectUri: 'https://multichat.home.almeris.net/auth/twitch/callback',
            authEndpoint: 'https://id.twitch.tv/oauth2/authorize',
            tokenEndpoint: 'https://id.twitch.tv/oauth2/token'
        });
    }

    getAuthUrl() {
        if (!this.clientId) return null;
        const params = new URLSearchParams({
            client_id: this.clientId,
            redirect_uri: this.redirectUri,
            response_type: 'code',
            scope: 'chat:read chat:edit channel:read:redemptions channel:read:subscriptions channel:read:cheers bits:read channel:read:stream_key'
        });
        return `${this.authEndpoint}?${params.toString()}`;
    }

    /**
     * Échange le code temporaire contre des jetons d'accès réels et les persiste
     * @param {string} code 
     * @param {number} userId 
     */
    async handleCallback(code, userId) {
        try {
            const response = await axios.post(this.tokenEndpoint, null, {
                params: {
                    client_id: this.clientId,
                    client_secret: this.clientSecret,
                    code: code,
                    grant_type: 'authorization_code',
                    redirect_uri: this.redirectUri
                }
            });
            this.tokens = response.data;

            // ⚡ CORRECTION : Utilisation du dépôt (Repository) hérité de BaseOAuthPlatform
            await this.platformRepo.saveTokens(userId, 'twitch', this.tokens);
            Logger.info(`[TWITCH-OAUTH] ✅ Jetons d'accès sauvegardés avec succès pour l'utilisateur ID: ${userId}`);
            return true;
        } catch (error) {
            Logger.error("[TWITCH-OAUTH] Échec de l'échange de jetons Helix :", error.message);
            return false;
        }
    }

    /**
     * ⚡ Rafraîchit automatiquement le jeton d'accès Twitch via le Refresh Token
     */
    async refreshAccessToken(userId, refreshToken) {
        Logger.info(`[TWITCH-OAUTH] 🔄 Tentative de rafraîchissement du jeton pour User ${userId}...`);
        try {
            const response = await axios.post(this.tokenEndpoint, null, {
                params: {
                    client_id: this.clientId,
                    client_secret: this.clientSecret,
                    grant_type: 'refresh_token',
                    refresh_token: refreshToken
                }
            });
            this.tokens = response.data;

            // ⚡ CORRECTION : Utilisation du dépôt
            await this.platformRepo.saveTokens(userId, this.name, this.tokens);

            Logger.info(`[TWITCH-OAUTH] ✅ Jeton rafraîchi et sauvegardé avec succès !`);
            return true;
        } catch (error) {
            Logger.error(`[TWITCH-OAUTH] Échec du rafraîchissement :`, error.response?.data || error.message);
            return false;
        }
    }

    // On neutralise temporairement le cycle de vie réseau au niveau de ce manager pur OAuth
    connect() { }
}

module.exports = TwitchOAuthManager;
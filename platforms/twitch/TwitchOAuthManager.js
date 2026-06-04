const BaseOAuthPlatform = require('../../core/BaseOAuthPlatform');
const axios = require('axios');

class TwitchOAuthManager extends BaseOAuthPlatform {
    constructor(config) {
        // Paramétrage de la couche d'authentification parente
        super('twitch', config, {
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
            scope: 'chat:read channel:read:redemptions channel:read:subscriptions channel:read:cheers bits:read channel:read:stream_key'
        });
        return `${this.authEndpoint}?${params.toString()}`;
    }

    async handleCallback(code) {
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
            const db = require('../../core/DatabaseManager');
            await db.saveTokens('twitch', this.tokens);
            return true;
        } catch (error) {
            console.error("[TWITCH-OAUTH] Erreur lors de l'échange du token :", error.message);
            return false;
        }
    }

    // On neutralise temporairement le cycle de vie réseau au niveau de ce manager pur OAuth
    connect() {}
}

module.exports = TwitchOAuthManager;
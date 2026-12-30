const axios = require('axios');
const Logger = require('../../../core/utils/Logger');

class TwitchApiClient {
    constructor(userId, oauthManager) {
        this.userId = userId;
        this.oauthManager = oauthManager;
        this.clientId = oauthManager.clientId;
    }

    async get(endpoint, params = {}) {
        return this._request('GET', endpoint, params);
    }

    async post(endpoint, data = {}) {
        // Pour un POST, on passe la payload dans le 4ème argument
        return this._request('POST', endpoint, {}, data);
    }

    /**
     * Moteur de requête générique avec conformité HTTP stricte (Anti-WAF)
     * @private
     */
    async _request(method, endpoint, params = {}, data = null) {
        if (!this.oauthManager.tokens?.access_token) {
            await this.oauthManager.loadUserCredentials(this.userId);
        }
        if (!this.oauthManager.tokens?.access_token && typeof this.oauthManager.loadAnyCredentials === 'function') {
            await this.oauthManager.loadAnyCredentials(this.userId);
        }
        if (!this.oauthManager.tokens?.access_token) {
            throw new Error("Non authentifié sur Twitch");
        }

        // Rafraîchissement préventif si la date d'expiration est connue et imminente (< 2 min)
        if (typeof this.oauthManager.isTokenExpiringSoon === 'function'
            && this.oauthManager.isTokenExpiringSoon(2 * 60 * 1000)
            && this.oauthManager.tokens?.refresh_token) {
            await this.oauthManager.refreshAccessToken(this.userId, this.oauthManager.tokens.refresh_token);
        }

        // 1. Préparation de la requête de base (Sans Content-Type !)
        const config = {
            method,
            url: `https://api.twitch.tv/helix${endpoint}`,
            headers: {
                'Client-ID': this.clientId,
                'Authorization': `Bearer ${this.oauthManager.tokens.access_token}`,
                'User-Agent': 'Focal-Multichat/1.5'
            },
            params
        };

        // 2. ⚡ STRICT COMPLIANCE : On n'ajoute le Body et le Content-Type QUE si c'est nécessaire
        if (method !== 'GET' && data) {
            config.data = data;
            config.headers['Content-Type'] = 'application/json';
        }

        try {
            return await axios(config);
        } catch (error) {
            // 🔄 Auto-rafraîchissement en cas d'expiration naturelle du jeton (401)
            if (error.response?.status === 401 && this.oauthManager.tokens?.refresh_token) {
                Logger.warn(`[TWITCH-API] Jeton expiré sur ${endpoint}. Auto-rafraîchissement en cours...`);
                
                const refreshed = await this.oauthManager.refreshAccessToken(this.userId, this.oauthManager.tokens.refresh_token);
                if (refreshed) {
                    // On met à jour le jeton dans les en-têtes et on rejoue la requête
                    config.headers['Authorization'] = `Bearer ${this.oauthManager.tokens.access_token}`;
                    return await axios(config);
                }
            }
            
            // 💡 Logs épurés en cas de nouveau rejet CloudFront
            if (error.response && error.response.data) {
                const isHtml = typeof error.response.data === 'string' && error.response.data.includes('<HTML>');
                Logger.error(`[TWITCH-API] Rejet (${error.response.status}) sur ${endpoint} :`, isHtml ? "Blocage WAF CloudFront" : JSON.stringify(error.response.data));
            }
            throw error;
        }
    }
}
module.exports = TwitchApiClient;
const axios = require('axios');
const Logger = require('../../../core/utils/Logger');

class TwitchApiClient {
    constructor(userId, oauthManager) {
        this.userId = userId;
        this.oauthManager = oauthManager;
        // ⚡ SÉCURISATION : On s'assure d'utiliser exactement le même Client ID que celui validé par l'OAuth
        this.clientId = oauthManager.clientId;
    }

    async get(endpoint, params = {}) {
        return this._request('GET', endpoint, params);
    }

    async post(endpoint, data = {}) {
        return this._request('POST', endpoint, {}, data);
    }

    /**
     * Moteur de requête générique avec Auto-Refresh et Anti-WAF intégrés
     * @private
     */
    async _request(method, endpoint, params = {}, data = {}) {
        if (!this.oauthManager.tokens?.access_token) {
            await this.oauthManager.loadUserCredentials(this.userId);
        }
        if (!this.oauthManager.tokens?.access_token) {
            throw new Error("Non authentifié sur Twitch");
        }

        const makeCall = () => axios({
            method,
            url: `https://api.twitch.tv/helix${endpoint}`,
            headers: {
                'Client-ID': this.clientId,
                'Authorization': `Bearer ${this.oauthManager.tokens.access_token}`,
                'Content-Type': 'application/json',
                // ⚡ CRUCIAL : Masque Axios derrière une signature personnalisée pour passer le pare-feu Twitch
                'User-Agent': 'Focal-Multichat/1.1.0'
            },
            params,
            data
        });

        try {
            return await makeCall();
        } catch (error) {
            // 🔄 INTERCEPTION MAGIQUE : Jeton expiré naturel (401)
            if (error.response?.status === 401 && this.oauthManager.tokens?.refresh_token) {
                Logger.warn(`[TWITCH-API] Jeton expiré sur ${endpoint}. Auto-rafraîchissement en cours...`);
                const refreshed = await this.oauthManager.refreshAccessToken(this.userId, this.oauthManager.tokens.refresh_token);
                if (refreshed) {
                    return await makeCall(); // Rejeu transparent
                }
            }
            
            // 💡 ENRICHISSEMENT DES LOGS : Capture le message exact de Twitch si l'erreur persiste
            if (error.response && error.response.data) {
                Logger.error(`[TWITCH-API] Rejet de Twitch (${error.response.status}) sur ${endpoint} :`, JSON.stringify(error.response.data));
            }
            throw error;
        }
    }
}
module.exports = TwitchApiClient;
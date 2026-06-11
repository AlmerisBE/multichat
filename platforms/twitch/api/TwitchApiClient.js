const axios = require('axios');
const Logger = require('../../../core/utils/Logger');

class TwitchApiClient {
    constructor(userId, oauthManager) {
        this.userId = userId;
        this.oauthManager = oauthManager;
        this.clientId = process.env.TWITCH_CLIENT_ID;
    }

    async get(endpoint, params = {}) {
        return this._request('GET', endpoint, params);
    }

    async post(endpoint, data = {}) {
        return this._request('POST', endpoint, {}, data);
    }

    /**
     * Moteur de requête générique avec Auto-Refresh intégré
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
                'Content-Type': 'application/json'
            },
            params,
            data
        });

        try {
            return await makeCall();
        } catch (error) {
            // ⚡ INTERCEPTION MAGIQUE : Si 401, on met en pause, on rafraîchit, et on rejoue la requête originale !
            if (error.response?.status === 401 && this.oauthManager.tokens?.refresh_token) {
                Logger.warn(`[TWITCH-API] Jeton expiré sur ${endpoint}. Auto-rafraîchissement en cours...`);
                const refreshed = await this.oauthManager.refreshAccessToken(this.userId, this.oauthManager.tokens.refresh_token);
                if (refreshed) {
                    return await makeCall(); // 🔄 Rejeu transparent
                }
            }
            throw error;
        }
    }
}
module.exports = TwitchApiClient;
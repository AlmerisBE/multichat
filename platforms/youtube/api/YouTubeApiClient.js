const { google } = require('googleapis');
const Logger = require('../../../core/utils/Logger');

class YouTubeApiClient {
    constructor(userId, oauthManager) {
        this.userId = userId;
        this.oauthManager = oauthManager;
    }

    /**
     * Fournit une instance google.youtube toujours authentifiée et capable d'auto-refresh
     */
    async getClient() {
        if (!this.oauthManager.oauth2Client || !this.oauthManager.tokens) {
            await this.oauthManager.loadUserCredentials(this.userId);
        }
        if (!this.oauthManager.oauth2Client || !this.oauthManager.tokens) {
            throw new Error("Client YouTube non authentifié");
        }
        return google.youtube({ version: 'v3', auth: this.oauthManager.oauth2Client });
    }
}
module.exports = YouTubeApiClient;
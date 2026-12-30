const BaseOAuthPlatform = require('../../../core/oauth/BaseOAuthPlatform');
const axios = require('axios');
const Logger = require('../../../core/utils/Logger');

class TwitchOAuthManager extends BaseOAuthPlatform {
    constructor(config, context, userId = null) {
        // Paramétrage de la couche d'authentification parente
        super('twitch', config, context, {
            clientId: process.env.TWITCH_CLIENT_ID,
            clientSecret: process.env.TWITCH_CLIENT_SECRET,
            redirectUri: process.env.TWITCH_REDIRECT_URI,
            authEndpoint: 'https://id.twitch.tv/oauth2/authorize',
            tokenEndpoint: 'https://id.twitch.tv/oauth2/token',
            requireState: true
        }, userId);

        this._refreshPromise = null;
    }

    getAuthUrl(state = null) {
        if (!this.clientId) return null;
        const params = new URLSearchParams({
            client_id: this.clientId,
            redirect_uri: this.redirectUri,
            response_type: 'code',
            scope: 'chat:read chat:edit channel:read:redemptions channel:read:subscriptions channel:read:cheers bits:read'
        });
        if (state) params.set('state', state);
        return `${this.authEndpoint}?${params.toString()}`;
    }

    isTokenExpiringSoon(bufferMs = 5 * 60 * 1000) {
        if (!this.tokens || !this.tokens.expires_at) return false;
        const expiresAt = Number(this.tokens.expires_at);
        if (!Number.isFinite(expiresAt)) return false;
        return (Date.now() + bufferMs) >= expiresAt;
    }

    /**
     * Échange le code temporaire contre des jetons d'accès réels et les persiste
     * sans muter l'instance maîtresse partagée (isolation multi-streamers).
     * @param {string} code 
     * @param {number} userId 
     */
    async handleCallback(code, userId) {
        if (!code || !userId) return false;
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

            const exchangedTokens = { ...(response.data || {}) };
            const expiresInSec = Number(exchangedTokens.expires_in) || 14400;
            exchangedTokens.expires_at = Date.now() + (expiresInSec * 1000);

            // Résolution de l'identité Twitch du streamer pour l'isolation multi-tenant IRC et l'affichage UI
            try {
                const userRes = await axios.get('https://api.twitch.tv/helix/users', {
                    headers: {
                        'Authorization': `Bearer ${exchangedTokens.access_token}`,
                        'Client-Id': this.clientId
                    }
                });
                const twitchUser = userRes.data?.data?.[0];
                if (twitchUser) {
                    exchangedTokens.login = twitchUser.login;
                    exchangedTokens.display_name = twitchUser.display_name || twitchUser.login;
                    exchangedTokens.twitch_user_id = twitchUser.id;
                }
            } catch (profileErr) {
                Logger.warn("[TWITCH-OAUTH] Impossible de récupérer le profil Helix initial :", profileErr.message);
            }

            if (this.userId !== null && this.userId === userId) {
                this.tokens = exchangedTokens;
            }

            await this.platformRepo.saveTokens(userId, 'twitch', exchangedTokens);
            Logger.info(`[TWITCH-OAUTH] ✅ Jetons d'accès sauvegardés avec succès pour l'utilisateur ID: ${userId}`);
            return true;
        } catch (error) {
            Logger.error("[TWITCH-OAUTH] Échec de l'échange de jetons Helix :", error.message);
            return false;
        }
    }

    /**
     * ⚡ Rafraîchit automatiquement le jeton d'accès Twitch via le Refresh Token
     * avec verrou de déduplication concurrente (_refreshPromise).
     */
    async refreshAccessToken(userId, refreshToken) {
        if (this._refreshPromise) {
            return await this._refreshPromise;
        }

        const effectiveRefresh = refreshToken || this.tokens?.refresh_token;
        if (!effectiveRefresh) return false;

        this._refreshPromise = (async () => {
            Logger.info(`[TWITCH-OAUTH] 🔄 Tentative de rafraîchissement du jeton pour User ${userId}...`);
            try {
                const response = await axios.post(this.tokenEndpoint, null, {
                    params: {
                        client_id: this.clientId,
                        client_secret: this.clientSecret,
                        grant_type: 'refresh_token',
                        refresh_token: effectiveRefresh
                    }
                });
                const expiresInSec = Number(response.data?.expires_in) || 14400;
                this.tokens = {
                    ...(this.tokens || {}),
                    ...response.data,
                    expires_at: Date.now() + (expiresInSec * 1000)
                };

                await this.platformRepo.saveTokens(userId, this.name, this.tokens, { preserveEnabled: true });
                this.emit('tokens_refreshed', this.tokens.access_token);

                Logger.info(`[TWITCH-OAUTH] ✅ Jeton rafraîchi et sauvegardé avec succès !`);
                return true;
            } catch (error) {
                const status = error.response?.status;
                Logger.error(`[TWITCH-OAUTH] Échec du rafraîchissement :`, error.response?.data || error.message);
                if (status === 400 || status === 401) {
                    await this.markAuthError(userId, 'token_revoked');
                }
                return false;
            }
        })();

        try {
            return await this._refreshPromise;
        } finally {
            this._refreshPromise = null;
        }
    }

    // On neutralise temporairement le cycle de vie réseau au niveau de ce manager pur OAuth
    connect() { }
}

module.exports = TwitchOAuthManager;
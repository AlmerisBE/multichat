const BaseOAuthPlatform = require('../core/BaseOAuthPlatform');
const tmi = require('tmi.js');
const axios = require('axios');
const twitchEventSub = require('./twitch-eventsub');

class TwitchPlatform extends BaseOAuthPlatform {
    constructor(config) {
        // Injection des paramètres spécialisés dans la classe mère d'authentification
        super('twitch', config, {
            clientId: process.env.TWITCH_CLIENT_ID,
            clientSecret: process.env.TWITCH_CLIENT_SECRET,
            redirectUri: 'https://multichat.home.almeris.net/auth/twitch/callback',
            authEndpoint: 'https://id.twitch.tv/oauth2/authorize',
            tokenEndpoint: 'https://id.twitch.tv/oauth2/token'
        });
        this.client = null;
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
            const db = require('../core/DatabaseManager');
            await db.saveTokens('twitch', this.tokens);
            return true;
        } catch (error) {
            console.error("[TWITCH] Erreur échange de token :", error.message);
            return false;
        }
    }

    connect() {
        const channelName = this.config.channelId.toLowerCase().trim();
        const tmiConfig = {
            options: { debug: false },
            connection: { reconnect: true, secure: true },
            channels: [channelName]
        };

        if (this.config.useOAuth && this.tokens) {
            console.log(`[TWITCH] Connexion authentifiée à la chaîne : ${channelName}`);
            tmiConfig.identity = {
                username: channelName,
                password: `oauth:${this.tokens.access_token}`
            };
        } else {
            console.log(`[TWITCH] Connexion anonyme à la chaîne : ${channelName}`);
        }

        this.client = new tmi.client(tmiConfig);

        this.client.on('message', (channel, tags, message, self) => {
            if (self) return;
            const author = tags['display-name'] || tags.username;
            this.emitMemberList([author]);

            if (tags['custom-reward-id']) {
                this.emitEvent('redeem', author, `A activé une récompense : "${message}"`);
                return;
            }
            this.emitMessage(author, message, tags.color || '#6441A5');
        });

        this.client.on('join', (channel, username, self) => {
            if (!self) this.emitMemberList([username]);
        });

        if (this.config.useOAuth) {
            twitchEventSub.connect(
                this.config, 
                (ev) => this.emitEvent(ev.type, ev.username, ev.detail_text),
                () => this.emitRollback()
            );
        }

        this.client.connect().catch(err => console.error("[TWITCH] Erreur IRC :", err.message));
    }

    sendMessage(text) {
        const channelName = this.config.channelId.toLowerCase().trim();
        if (this.client && this.client.readyState() === "OPEN") {
            this.client.say(channelName, text).catch(e => console.error("[TWITCH] Erreur d'envoi :", e));
        }
    }

    disconnect() {
        twitchEventSub.disconnect();
        if (this.client) {
            this.client.disconnect();
            this.client = null;
        }
    }
}

module.exports = TwitchPlatform;
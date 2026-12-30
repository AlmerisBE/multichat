const tmi = require('tmi.js');
const TwitchEventSubManager = require('./TwitchEventSubManager');
const Logger = require('../../../core/utils/Logger');

class TwitchEventManager {
    constructor(config, authManager, apiClient, eventEmitterCallback) {
        this.config = config;
        this.auth = authManager;
        this.emitToPlatform = eventEmitterCallback;
        this.apiClient = apiClient;
        this.client = null;
        this.reconnectTimer = null;
        this._tokenRefreshHandler = null;
        
        // 🧱 COMPOSITION POO : On instancie la sous-classe EventSub dédiée
        this.eventSub = new TwitchEventSubManager(this.apiClient);
    }

    _resolveChannelName() {
        return (this.auth?.tokens?.login || this.config.channelId || '').toLowerCase().trim();
    }

    _bindTokenRefreshSync() {
        this._unbindTokenRefreshSync();
        if (this.auth && typeof this.auth.on === 'function') {
            this._tokenRefreshHandler = (newAccessToken) => {
                if (this.client?.opts?.identity && newAccessToken) {
                    this.client.opts.identity.password = `oauth:${newAccessToken}`;
                    Logger.info("[TWITCH-EVENTS] 🔑 Mot de passe IRC synchronisé avec le nouveau jeton OAuth.");
                }
            };
            this.auth.on('tokens_refreshed', this._tokenRefreshHandler);
        }
    }

    _unbindTokenRefreshSync() {
        if (this._tokenRefreshHandler && this.auth && typeof this.auth.off === 'function') {
            this.auth.off('tokens_refreshed', this._tokenRefreshHandler);
        } else if (this._tokenRefreshHandler && this.auth && typeof this.auth.removeListener === 'function') {
            this.auth.removeListener('tokens_refreshed', this._tokenRefreshHandler);
        }
        this._tokenRefreshHandler = null;
    }

    /**
     * Démarre l'écoute IRC et injecte l'ID utilisateur dans EventSub
     * @param {number} userId - L'identifiant de la session streamer
     */
    start(userId) {
        if (this.client) {
            this.stop();
        }

        const channelName = this._resolveChannelName();
        if (!channelName) {
            Logger.warn("[TWITCH-EVENTS] Aucun nom de chaîne Twitch résolu pour l'écoute IRC.");
            return;
        }
        const tmiConfig = {
            options: { debug: false },
            connection: { reconnect: true, secure: true },
            channels: [channelName]
        };

        if (this.config.useOAuth && this.auth.tokens) {
            Logger.info(`[TWITCH-EVENTS] Liaison IRC authentifiée à la chaîne : ${channelName}`);
            tmiConfig.identity = {
                username: channelName,
                password: `oauth:${this.auth.tokens.access_token}`
            };
        } else {
            Logger.info(`[TWITCH-EVENTS] Liaison IRC anonyme à la chaîne : ${channelName}`);
        }

        this.client = new tmi.client(tmiConfig);
        this._bindTokenRefreshSync();

        // 💬 ÉCOUTE DU CHAT IRC TRADITIONNEL ENRICHI
        this.client.on('message', (channel, tags, message, self) => {
            if (self) return;
            const author = tags['display-name'] || tags.username;

            this.emitToPlatform('members', [author]);

            // 🟢 CAS 1 : RÉCOMPENSE DE POINTS DE CHAÎNE (Redeem) AVEC TEXTE
            if (tags['custom-reward-id']) {
                this.emitToPlatform('event', { type: 'redeem', username: author, detail_text: `A activé une récompense : "${message}"` });
                
                this.emitToPlatform('message', {
                    author,
                    text: message,
                    color: tags.color || '#6441A5',
                    isHighlight: true,
                    meta: {
                        type: 'twitch_redeem',
                        detail: 'Points de chaîne'
                    }
                });
                return;
            }

            // 🟢 CAS 2 : MESSAGE AVEC CHEER (BITS)
            if (tags.bits) {
                const bitsAmount = parseInt(tags.bits, 10);
                this.emitToPlatform('event', { type: 'cheer', username: author, detail_text: `A envoyé ${bitsAmount} Bits !` });

                this.emitToPlatform('message', {
                    author,
                    text: message,
                    color: tags.color || '#9a22b8',
                    isHighlight: true,
                    meta: {
                        type: 'twitch_cheer',
                        amount: `${bitsAmount} Bits`
                    }
                });
                return;
            }

            // Message de chat standardisé
            this.emitToPlatform('message', { author, text: message, color: tags.color || '#6441A5' });
        });

        this.client.on('join', (channel, username, self) => {
            if (!self) this.emitToPlatform('members', [username]);
        });

        // 🔌 ALLUMAGE : On passe l'userId à la méthode connect de l'instance EventSub
        if (this.config.useOAuth) {
            this.eventSub.connect(
                userId,
                this.config,
                (ev) => this.emitToPlatform('event', ev),
                () => this.emitToPlatform('rollback', null)
            );
        }

        const connectIrc = async () => {
            if (this.config.useOAuth
                && typeof this.auth?.isTokenExpiringSoon === 'function'
                && this.auth.isTokenExpiringSoon()
                && this.auth.tokens?.refresh_token
                && typeof this.auth.refreshAccessToken === 'function') {
                const ok = await this.auth.refreshAccessToken(userId, this.auth.tokens.refresh_token);
                if (ok && this.client?.opts?.identity) {
                    this.client.opts.identity.password = `oauth:${this.auth.tokens.access_token}`;
                }
            }
            if (!this.client) return;
            await this.client.connect();
        };

        connectIrc().catch((err) => {
            Logger.error("[TWITCH-EVENTS] Erreur de connexion IRC :", err.message || err);
            
            // ⚡ RÉSILIENCE ACTIVE : On force un rafraîchissement explicite du jeton OAuth avant de reconnecter IRC
            this.reconnectTimer = setTimeout(async () => {
                if (!this.client) return;
                if (this.auth?.tokens?.refresh_token && typeof this.auth.refreshAccessToken === 'function') {
                    await this.auth.refreshAccessToken(userId, this.auth.tokens.refresh_token);
                }
                if (this.auth?.tokens && this.client.opts?.identity) {
                    this.client.opts.identity.password = `oauth:${this.auth.tokens.access_token}`;
                }
                Logger.info("[TWITCH-EVENTS] Tentative de reconnexion au chat IRC post-rafraîchissement...");
                this.client.connect().catch((e) => Logger.error("[TWITCH-EVENTS] Échec définitif IRC :", e.message || e));
            }, 5000);
        });
    }

    /**
     * ⚡ ENVOI : Poste un message sur le chat IRC Twitch
     */
    async sendChatMessage(text) {
        const channelName = this._resolveChannelName();
        
        // 1. On vérifie que le client existe et est bien connecté au serveur Twitch
        if (!this.client || this.client.readyState() !== "OPEN") {
            Logger.warn("[TWITCH-EVENTS] Impossible d'envoyer le message : le client IRC est déconnecté ou en veille.");
            return false;
        }

        try {
            // 2. On attend la confirmation d'envoi de la part de tmi.js
            await this.client.say(channelName, text);
            return true;
        } catch (e) {
            Logger.error("[TWITCH-EVENTS] Échec de l'envoi du message :", e.message || e);
            return false;
        }
    }

    stop() {
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }
        this._unbindTokenRefreshSync();
        // 🛑 Arrêt via la méthode de l'instance
        this.eventSub.disconnect();
        if (this.client) {
            this.client.disconnect();
            this.client = null;
            Logger.info("[TWITCH-EVENTS] Flux d'écoute fermés avec succès.");
        }
    }
}

module.exports = TwitchEventManager;
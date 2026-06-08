const WebSocket = require('ws');
const axios = require('axios');
const db = require('../../core/database/DatabaseManager');
const Logger = require('../../core/utils/Logger');

class TwitchEventSubManager {
    constructor(authManager) {
        this.auth = authManager;
        this.ws = null;
        this.tokens = null;
        this.clientId = process.env.TWITCH_CLIENT_ID;
        this.config = null;
        this.onStreamEvent = null;
        this.onRollback = null;
    }

    /**
     * Initialise la connexion et configure les écouteurs de paquets
     */
    async connect(userId, config, onStreamEvent, onRollback) {
        if (!config.enabled || !config.useOAuth) return;

        this.userId = userId;

        this.config = config;
        this.onStreamEvent = onStreamEvent;
        this.onRollback = onRollback;

        try {
            // 🔒 RECTIFIÉ : Utilisation de la nouvelle signature multi-utilisateur
            this.tokens = await db.getTokens(userId, 'twitch');
            
            if (!this.tokens) {
                Logger.error(`[TWITCH-EVENTSUB] Impossible de démarrer : Jetons OAuth absents pour l'utilisateur ${userId}.`);
                return;
            }

            Logger.info("[TWITCH-EVENTSUB] Connexion au WebSocket Twitch EventSub...");
            this.ws = new WebSocket('wss://eventsub.wss.twitch.tv/ws');

            this._setupWebSocketListeners();

        } catch (error) {
            Logger.error("[TWITCH-EVENTSUB] Erreur lors de la phase d'initialisation :", error.message);
        }
    }

    /**
     * Coupe proprement la connexion active du WebSocket
     */
    disconnect() {
        if (this.ws) {
            this.ws.close();
            this.ws = null;
            Logger.info("[TWITCH-EVENTSUB] Connexion WebSocket explicitement fermée.");
        }
    }

    /**
     * Câblage interne des écouteurs bas niveau du WebSocket
     * @private
     */
    _setupWebSocketListeners() {
        this.ws.on('open', () => {
            Logger.info("[TWITCH-EVENTSUB] Connecté au serveur EventSub.");
        });

        this.ws.on('message', async (data) => {
            try {
                const message = JSON.parse(data.toString());
                await this._handleIncomingMessage(message);
            } catch (err) {
                Logger.error("[TWITCH-EVENTSUB] Erreur de parsing du message reçu :", err.message);
            }
        });

        this.ws.on('close', (code) => {
            Logger.info(`[TWITCH-EVENTSUB] Déconnecté de Twitch (Code: ${code}). Tentative de reconnexion dans 15 secondes...`);
            if (this.ws) {
                setTimeout(() => this.connect(this.config, this.onStreamEvent, this.onRollback), 15000);
            }
        });

        this.ws.on('error', (err) => {
            Logger.error("[TWITCH-EVENTSUB] Exception détectée sur le WebSocket :", err.message);
        });
    }

    /**
     * Interprète la nature du message WebSocket envoyé par Twitch (Welcome, Notification, Keepalive...)
     * @private
     */
    async _handleIncomingMessage(message) {
        const messageType = message.metadata.message_type;

        // Cas A : Validation de session par Twitch -> Inscription aux abonnements thématiques
        if (messageType === 'session_welcome') {
            const sessionId = message.payload.session.id;
            Logger.info(`[TWITCH-EVENTSUB] Session validée. ID: ${sessionId}`);
            
            const userId = await this._getTwitchUserId();
            if (userId) {
                await this._subscribeToEvent(sessionId, userId, 'channel.channel_points_custom_reward_redemption.add', '1');
                await this._subscribeToEvent(sessionId, userId, 'channel.subscribe', '1');
                await this._subscribeToEvent(sessionId, userId, 'channel.subscription.gift', '1');
                await this._subscribeToEvent(sessionId, userId, 'stream.online', '1');
                await this._subscribeToEvent(sessionId, userId, 'stream.offline', '1');

                setTimeout(async () => {
                    await this._subscribeToEvent(sessionId, userId, 'channel.cheer', '1');
                }, 500);
            }
        }

        // Cas B : Routage des alertes de flux interceptées en direct
        if (messageType === 'notification') {
            const event = message.payload.event;
            const subscriptionType = message.metadata.subscription_type;
            
            let payloadEvent = {
                platform: 'twitch',
                username: event.user_name || event.user_login || 'Système',
                timestamp: Date.now()
            };

            switch (subscriptionType) {
                case 'stream.online':
                    Logger.info("🔴 [TWITCH-EVENTSUB] Flux matériel détecté EN LIGNE !");
                    payloadEvent.type = 'live_online';
                    payloadEvent.detail_text = "Début de la diffusion en direct !";
                    if (this.onStreamEvent) this.onStreamEvent(payloadEvent);
                    break;

                case 'stream.offline':
                    Logger.info("⚫ [TWITCH-EVENTSUB] Flux matériel détecté HORS LIGNE.");
                    payloadEvent.type = 'live_offline';
                    payloadEvent.detail_text = "Fin de la diffusion en direct.";
                    if (this.onStreamEvent) this.onStreamEvent(payloadEvent);
                    break;

                case 'channel.channel_points_custom_reward_redemption.add':
                    payloadEvent.type = 'redeem'; 
                    payloadEvent.detail_text = `Récompense : ${event.reward.title}`;
                    if (this.onStreamEvent) this.onStreamEvent(payloadEvent);
                    break;

                case 'channel.subscribe':
                    payloadEvent.type = 'sub'; 
                    const tier = event.tier === 'Prime' ? 'Prime' : `Tier ${event.tier / 1000}`;
                    payloadEvent.detail_text = event.is_gift ? `A reçu un abonnement (${tier}) !` : `Nouvel abonnement (${tier}) !`;
                    if (this.onStreamEvent) this.onStreamEvent(payloadEvent);
                    break;

                case 'channel.subscription.gift':
                    payloadEvent.type = 'sub'; 
                    const totalGifts = event.total || 1;
                    payloadEvent.detail_text = totalGifts > 1 ? `A offert ${totalGifts} abonnements à la communauté !` : `A offert un abonnement à un spectateur !`;
                    if (this.onStreamEvent) this.onStreamEvent(payloadEvent);
                    break;

                case 'channel.cheer':
                    payloadEvent.type = 'cheer'; 
                    payloadEvent.detail_text = `A envoyé ${event.bits} Bits ! ${event.message ? `"${event.message}"` : ''}`;
                    if (this.onStreamEvent) this.onStreamEvent(payloadEvent);
                    break;
            }
        }
    }

    /**
     * Extrait l'identifiant numérique unique du diffuseur Twitch Helix
     * @private
     */
    async _getTwitchUserId() {
        try {
            const response = await axios.get('https://api.twitch.tv/helix/users', {
                headers: {
                    'Client-ID': this.clientId,
                    'Authorization': `Bearer ${this.tokens.access_token}`
                }
            });
            return response.data.data[0]?.id;
        } catch (err) {
            // ⚡ INTERCEPTION : Le jeton est expiré !
            if (err.response?.status === 401 && this.tokens?.refresh_token) {
                Logger.warn("[TWITCH-EVENTSUB] Jeton expiré (401). Lancement du rafraîchissement automatique...");
                
                // On demande au manager OAuth parent de rafraîchir
                const isRefreshed = await this.auth.refreshAccessToken(this.userId, this.tokens.refresh_token);
                
                if (isRefreshed) {
                    this.tokens = this.auth.tokens; // On met à jour notre copie locale
                    return this._getTwitchUserId(); // 🔄 On relance la requête récursivement !
                }
            }

            // Si ce n'est pas un 401, ou si le rafraîchissement a échoué, on annule tout (Rollback)
            Logger.error("[TWITCH-EVENTSUB] Échec Helix récupération User ID :", err.response?.data || err.message);
            if (this.onRollback) this.onRollback();
            return null;
        }
    }

    /**
     * Enregistre un abonnement de webhook WebSocket auprès de l'API de Twitch
     * @private
     */
    async _subscribeToEvent(sessionId, userId, type, version = '1') {
        try {
            await axios.post('https://api.twitch.tv/helix/eventsub/subscriptions', {
                type: type,
                version: version,
                condition: { broadcaster_user_id: userId },
                transport: {
                    method: 'websocket',
                    session_id: sessionId
                }
            }, {
                headers: {
                    'Client-ID': this.clientId,
                    'Authorization': `Bearer ${this.tokens.access_token}`,
                    'Content-Type': 'application/json'
                }
            });
            Logger.info(`[TWITCH-EVENTSUB] Abonnement validé avec succès pour : ${type}`);
        } catch (err) {
            Logger.error(`[TWITCH-EVENTSUB] Échec d'abonnement Twitch Helix [${type}] :`, err.response?.data?.message || err.message);
        }
    }
}

module.exports = TwitchEventSubManager;
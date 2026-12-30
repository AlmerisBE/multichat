const WebSocket = require('ws');
const Logger = require('../../../core/utils/Logger');

class TwitchEventSubManager {
    constructor(apiClient) {
        this.api = apiClient; // ⚡ Injection du client API
        this.ws = null;
        this.reconnectTimer = null;
        this.cheerSubTimer = null;
        this.shouldReconnect = false;
        this.config = null;
        this.onStreamEvent = null;
        this.onRollback = null;

        this.eventHandlers = {
            'stream.online': (event) => {
                Logger.info("🔴 [TWITCH-EVENTSUB] Flux matériel détecté EN LIGNE !");
                return { type: 'live_online', detail_text: "Début de la diffusion en direct !" };
            },
            
            'stream.offline': (event) => {
                Logger.info("⚫ [TWITCH-EVENTSUB] Flux matériel détecté HORS LIGNE.");
                return { type: 'live_offline', detail_text: "Fin de la diffusion en direct." };
            },
            
            'channel.channel_points_custom_reward_redemption.add': (event) => {
                return { type: 'redeem', detail_text: `Récompense : ${event.reward.title}` };
            },
            
            'channel.subscribe': (event) => {
                const tier = event.tier === 'Prime' ? 'Prime' : `Tier ${event.tier / 1000}`;
                const result = {
                    type: 'sub',
                    detail_text: event.is_gift ? `A reçu un abonnement (${tier}) !` : `Nouvel abonnement (${tier}) !`
                };
                if (event.is_gift) {
                    result.isGiftRecipient = true;
                }
                return result;
            },
            
            'channel.subscription.message': (event) => {
                const tier = event.tier === 'Prime' ? 'Prime' : `Tier ${Number(event.tier || 1000) / 1000}`;
                const months = event.cumulative_months || 1;
                const msgText = event.message?.text ? ` : "${event.message.text}"` : '';
                return {
                    type: 'sub',
                    detail_text: `Réabonnement (${months} mois, ${tier})${msgText}`,
                    chatHighlight: {
                        text: event.message?.text || '',
                        color: '#ffd700',
                        meta: { type: 'twitch_sub', detail: `${months} mois (${tier})` }
                    }
                };
            },

            'channel.subscription.gift': (event) => {
                const totalGifts = event.total || 1;
                return { 
                    type: 'sub_gift',
                    detail_text: totalGifts > 1 ? `A offert ${totalGifts} abonnements à la communauté !` : `A offert un abonnement à un spectateur !` 
                };
            },
            
            'channel.cheer': (event) => {
                return { 
                    type: 'cheer', 
                    detail_text: `A envoyé ${event.bits} Bits ! ${event.message ? `"${event.message}"` : ''}` 
                };
            }
        };
    }

    /**
     * Initialise la connexion et configure les écouteurs de paquets
     */
    async connect(userId, config, onStreamEvent, onRollback, wsUrl = 'wss://eventsub.wss.twitch.tv/ws') {
        if (!config.enabled || !config.useOAuth) return;
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }
        if (this.cheerSubTimer) {
            clearTimeout(this.cheerSubTimer);
            this.cheerSubTimer = null;
        }
        if (this.ws) {
            const oldWs = this.ws;
            this.ws = null;
            try { oldWs.removeAllListeners(); oldWs.close(); } catch (_) {}
        }

        this.userId = userId;
        this.config = config;
        this.onStreamEvent = onStreamEvent;
        this.onRollback = onRollback;
        this.shouldReconnect = true;

        try {
            Logger.info("[TWITCH-EVENTSUB] Connexion au WebSocket Twitch EventSub...");
            this.ws = new WebSocket(wsUrl);
            this._setupWebSocketListeners(wsUrl !== 'wss://eventsub.wss.twitch.tv/ws');
        } catch (error) {
            Logger.error("[TWITCH-EVENTSUB] Erreur lors de la phase d'initialisation :", error.message);
        }
    }

    /**
     * Coupe proprement la connexion active du WebSocket
     */
    disconnect() {
        this.shouldReconnect = false;
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }
        if (this.cheerSubTimer) {
            clearTimeout(this.cheerSubTimer);
            this.cheerSubTimer = null;
        }
        if (this.ws) {
            const currentWs = this.ws;
            this.ws = null;
            currentWs.close();
            Logger.info("[TWITCH-EVENTSUB] Connexion WebSocket explicitement fermée.");
        }
    }

    /**
     * Câblage interne des écouteurs bas niveau du WebSocket
     * @private
     */
    _setupWebSocketListeners(isMigration = false) {
        const socketRef = this.ws;

        socketRef.on('open', () => {
            Logger.info("[TWITCH-EVENTSUB] Connecté au serveur EventSub.");
        });

        socketRef.on('message', async (data) => {
            try {
                const message = JSON.parse(data.toString());
                await this._handleIncomingMessage(message, isMigration);
            } catch (err) {
                Logger.error("[TWITCH-EVENTSUB] Erreur de parsing du message reçu :", err.message);
            }
        });

        socketRef.on('close', (code) => {
            if (this.ws === socketRef && this.shouldReconnect) {
                Logger.info(`[TWITCH-EVENTSUB] Déconnecté de Twitch (Code: ${code}). Tentative de reconnexion dans 15 secondes...`);
                this.reconnectTimer = setTimeout(() => this.connect(this.userId, this.config, this.onStreamEvent, this.onRollback), 15000);
            }
        });

        socketRef.on('error', (err) => {
            Logger.error("[TWITCH-EVENTSUB] Exception détectée sur le WebSocket :", err.message);
        });
    }

    /**
     * Vérifie à la connexion initiale si un flux Twitch est déjà en cours (rattrapage d'ouverture tardive)
     * @private
     */
    async _checkInitialLiveState(twitchUserId) {
        if (!this.api || typeof this.api.get !== 'function' || !twitchUserId) return;
        try {
            const res = await this.api.get('/streams', { user_id: twitchUserId });
            const activeStream = res?.data?.data?.[0];
            if (activeStream && this.onStreamEvent) {
                Logger.info("🔴 [TWITCH-EVENTSUB] Diffusion Twitch déjà en cours détectée au démarrage !");
                this.onStreamEvent({
                    platform: 'twitch',
                    username: activeStream.user_name || activeStream.user_login || 'Système',
                    timestamp: Date.now(),
                    type: 'live_online',
                    detail_text: "Diffusion en direct déjà en cours (rattrapage automatique)."
                });
            }
        } catch (err) {
            Logger.warn("[TWITCH-EVENTSUB] Impossible de vérifier l'état live initial :", err.message);
        }
    }

    /**
     * Interprète la nature du message WebSocket envoyé par Twitch
     * @private
     */
    async _handleIncomingMessage(message, isMigration = false) {
        const messageType = message.metadata?.message_type;

        // Cas Reconnect : Migration transparente demandée par Twitch
        if (messageType === 'session_reconnect') {
            const reconnectUrl = message.payload?.session?.reconnect_url;
            if (reconnectUrl) {
                Logger.info("[TWITCH-EVENTSUB] Signal session_reconnect reçu. Bascule vers le nouveau nœud...");
                await this.connect(this.userId, this.config, this.onStreamEvent, this.onRollback, reconnectUrl);
            }
            return;
        }

        // Cas A : Validation de session par Twitch -> Inscription aux abonnements
        if (messageType === 'session_welcome') {
            const sessionId = message.payload.session.id;
            Logger.info(`[TWITCH-EVENTSUB] Session validée. ID: ${sessionId}`);
            if (isMigration) return;
            
            const twitchUserId = await this._getTwitchUserId();
            if (twitchUserId) {
                await this._subscribeToEvent(sessionId, twitchUserId, 'channel.channel_points_custom_reward_redemption.add', '1');
                await this._subscribeToEvent(sessionId, twitchUserId, 'channel.subscribe', '1');
                await this._subscribeToEvent(sessionId, twitchUserId, 'channel.subscription.message', '1');
                await this._subscribeToEvent(sessionId, twitchUserId, 'channel.subscription.gift', '1');
                await this._subscribeToEvent(sessionId, twitchUserId, 'stream.online', '1');
                await this._subscribeToEvent(sessionId, twitchUserId, 'stream.offline', '1');

                this.cheerSubTimer = setTimeout(async () => {
                    this.cheerSubTimer = null;
                    if (this.shouldReconnect) {
                        await this._subscribeToEvent(sessionId, twitchUserId, 'channel.cheer', '1');
                    }
                }, 500);

                // Rattrapage immédiat si le live Twitch a démarré avant l'ouverture de Focal
                await this._checkInitialLiveState(twitchUserId);
            }
            return;
        }

        // Cas B : Routage dynamique des alertes (Principe OCP Respecté)
        if (messageType === 'notification') {
            const event = message.payload.event;
            const subscriptionType = message.metadata.subscription_type;
            
            const handler = this.eventHandlers[subscriptionType];

            if (handler) {
                const partialPayload = handler(event);
                
                if (this.onStreamEvent && partialPayload) {
                    this.onStreamEvent({
                        platform: 'twitch',
                        username: event.user_name || event.broadcaster_user_name || event.user_login || event.broadcaster_user_login || 'Système',
                        timestamp: Date.now(),
                        ...partialPayload
                    });
                }
            } else {
                Logger.warn(`[TWITCH-EVENTSUB] Événement ignoré ou non géré : ${subscriptionType}`);
            }
        }
    }

    /**
     * Extrait l'identifiant numérique unique du diffuseur Twitch Helix
     * @private
     */
    async _getTwitchUserId() {
        const cachedTokenId = this.api.oauthManager?.tokens?.twitch_user_id;
        if (cachedTokenId) return cachedTokenId;
        try {
            const response = await this.api.get('/users');
            return response.data.data[0]?.id;
        } catch (err) {
            Logger.error("[TWITCH-EVENTSUB] Échec récupération User ID :", err.message);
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
            await this.api.post('/eventsub/subscriptions', {
                type, version, condition: { broadcaster_user_id: userId },
                transport: { method: 'websocket', session_id: sessionId }
            });
            Logger.info(`[TWITCH-EVENTSUB] Abonnement validé avec succès pour : ${type}`);
        } catch (err) {
            Logger.error(`[TWITCH-EVENTSUB] Échec d'abonnement [${type}] :`, err.response?.data?.message || err.message);
        }
    }
}

module.exports = TwitchEventSubManager;
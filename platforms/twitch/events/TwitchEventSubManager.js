const WebSocket = require('ws');
const Logger = require('../../../core/utils/Logger');

class TwitchEventSubManager {
    constructor(apiClient) {
        this.api = apiClient; // ⚡ Injection du client API
        this.ws = null;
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
                return { 
                    type: 'sub', 
                    detail_text: event.is_gift ? `A reçu un abonnement (${tier}) !` : `Nouvel abonnement (${tier}) !` 
                };
            },
            
            'channel.subscription.gift': (event) => {
                const totalGifts = event.total || 1;
                return { 
                    type: 'sub', 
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
    async connect(userId, config, onStreamEvent, onRollback) {
        if (!config.enabled || !config.useOAuth) return;
        this.userId = userId;
        this.config = config;
        this.onStreamEvent = onStreamEvent;
        this.onRollback = onRollback;

        try {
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
                setTimeout(() => this.connect(this.userId, this.config, this.onStreamEvent, this.onRollback), 15000);
            }
        });

        this.ws.on('error', (err) => {
            Logger.error("[TWITCH-EVENTSUB] Exception détectée sur le WebSocket :", err.message);
        });
    }

    /**
     * Interprète la nature du message WebSocket envoyé par Twitch
     * @private
     */
    async _handleIncomingMessage(message) {
        const messageType = message.metadata.message_type;

        // Cas A : Validation de session par Twitch -> Inscription aux abonnements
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
                        username: event.user_name || event.user_login || 'Système',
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
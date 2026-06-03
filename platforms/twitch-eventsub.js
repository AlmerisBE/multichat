const WebSocket = require('ws');
const axios = require('axios');
const db = require('../core/database');

let ws = null;
let twitchTokens = null;
const clientId = process.env.TWITCH_CLIENT_ID;

/**
 * Lance la connexion EventSub
 */
async function connect(config, onStreamEvent) {
    if (!config.enabled || !config.useOAuth) return;

    // 1. Récupération des jetons OAuth de la BDD
    twitchTokens = await db.getTokens('twitch');
    if (!twitchTokens) {
        console.error("[EventSub] Impossible de se connecter, jetons OAuth manquants en BDD.");
        return;
    }

    console.log("[EventSub] Connexion au WebSocket Twitch EventSub...");
    ws = new WebSocket('wss://eventsub.wss.twitch.tv/ws');

    ws.on('open', () => {
        console.log("[EventSub] Connecté au serveur EventSub.");
    });

    ws.on('message', async (data) => {
        const message = JSON.parse(data.toString());
        const messageType = message.metadata.message_type;

        // A. Réception de l'ID de session (Obligatoire pour l'abonnement)
        if (messageType === 'session_welcome') {
            const sessionId = message.payload.session.id;
            console.log(`[EventSub] Session validée. ID: ${sessionId}`);
            
            // Récupération de l'ID utilisateur Twitch (nécessaire pour cibler votre chaîne)
            const userId = await getTwitchUserId();
            if (userId) {
                // On s'abonne aux Points de Chaîne (Redeems)
                subscribeToEvent(sessionId, userId, 'channel.channel_points_custom_reward_redemption.add');
            }
        }

        // B. Réception d'une alerte en temps réel !
        if (messageType === 'notification') {
            const event = message.payload.event;
            const eventType = message.metadata.subscription_type;

            if (eventType === 'channel.channel_points_custom_reward_redemption.add') {
                console.log(`[EventSub] Alerte reçue ! Récompense: ${event.reward.title} par ${event.user_name}`);
                
                if (onStreamEvent) {
                    onStreamEvent({
                        platform: 'twitch',
                        type: 'redeem',
                        username: event.user_name || event.user_login,
                        detail_text: `Récompense : ${event.reward.title}`,
                        timestamp: Date.now()
                    });
                }
            }
        }
    });

    ws.on('close', (code, reason) => {
        // Si la fermeture vient d'une erreur normale ou d'une perte de réseau, on reconnecte
        console.log(`[EventSub] Déconnecté de Twitch (Code: ${code}). Tentative de reconnexion dans 15 secondes...`);
        setTimeout(() => connect(config, onStreamEvent), 15000);
    });

    ws.on('error', (err) => {
        console.error("[EventSub] Erreur sur le WebSocket :", err.message);
    });
}

/**
 * Interroge l'API Twitch pour transformer le nom du canal en ID numérique
 */
async function getTwitchUserId() {
    try {
        const response = await axios.get('https://api.twitch.tv/helix/users', {
            headers: {
                'Client-ID': clientId,
                'Authorization': `Bearer ${twitchTokens.access_token}`
            }
        });
        return response.data.data[0]?.id;
    } catch (err) {
        console.error("[EventSub] Échec de la récupération du Twitch User ID :", err.response?.data || err.message);
        return null;
    }
}

/**
 * Envoie la demande d'abonnement à l'API Twitch pour lier l'événement à notre WebSocket
 */
async function subscribeToEvent(sessionId, userId, type) {
    try {
        await axios.post('https://api.twitch.tv/helix/eventsub/subscriptions', {
            type: type,
            version: '1',
            condition: { broadcaster_user_id: userId },
            transport: {
                method: 'websocket',
                session_id: sessionId
            }
        }, {
            headers: {
                'Client-ID': clientId,
                'Authorization': `Bearer ${twitchTokens.access_token}`,
                'Content-Type': 'application/json'
            }
        });
        console.log(`[EventSub] Abonnement réussi au type : ${type}`);
    } catch (err) {
        console.error(`[EventSub] Échec de l'abonnement à ${type} :`, err.response?.data || err.message);
    }
}

function disconnect() {
    if (ws) {
        ws.close();
        ws = null;
    }
}

module.exports = { connect, disconnect };
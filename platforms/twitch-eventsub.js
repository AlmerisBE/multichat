const WebSocket = require('ws');
const axios = require('axios');
const db = require('../core/database');

let ws = null;
let twitchTokens = null;
const clientId = process.env.TWITCH_CLIENT_ID;

async function connect(config, onStreamEvent) {
    if (!config.enabled || !config.useOAuth) return;

    twitchTokens = await db.getTokens('twitch');
    if (!twitchTokens) {
        console.error("[EventSub] Impossible de se connecter, jetons OAuth manquants.");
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

        // A. Réception de l'ID de session -> On s'abonne en masse
        if (messageType === 'session_welcome') {
            const sessionId = message.payload.session.id;
            console.log(`[EventSub] Session validée. ID: ${sessionId}`);
            
            const userId = await getTwitchUserId();
            if (userId) {
                // 1. Points de chaîne (Redeems)
                subscribeToEvent(sessionId, userId, 'channel.channel_points_custom_reward_redemption.add', '1');
                // 2. Abonnements (Subs & Resubs)
                subscribeToEvent(sessionId, userId, 'channel.subscribe', '1');
                // 3. Abonnements Offerts (Sub Gifts)
                subscribeToEvent(sessionId, userId, 'channel.subscription.gift', '1');
                // 4. Cheers (Bits)
                setTimeout(() => {
                    subscribeToEvent(sessionId, userId, 'channel.cheer', '1');
                }, 500);
            }
        }

        // B. Réception des alertes en temps réel
        if (messageType === 'notification') {
            const event = message.payload.event;
            const eventType = message.metadata.subscription_type;
            
            let payloadEvent = {
                platform: 'twitch',
                username: event.user_name || event.user_login,
                timestamp: Date.now()
            };

            switch (eventType) {
                // 🔍 Cas 1 : Points de chaîne
                case 'channel.channel_points_custom_reward_redemption.add':
                    console.log(`[EventSub] Alerte Points de Chaîne de ${event.user_name}`);
                    payloadEvent.type = 'redeem'; // Prendra la couleur Cyan automatique de style.css
                    payloadEvent.detail_text = `Récompense : ${event.reward.title}`;
                    if (onStreamEvent) onStreamEvent(payloadEvent);
                    break;

                // 🔍 Cas 2 : Abonnements (Nouveaux et renouvellements)
                case 'channel.subscribe':
                    console.log(`[EventSub] Alerte Abonnement de ${event.user_name}`);
                    payloadEvent.type = 'sub'; // Couleur Or (#ffd700) dans style.css
                    const tier = event.tier === 'Prime' ? 'Prime' : `Tier ${event.tier / 1000}`;
                    payloadEvent.detail_text = event.is_gift 
                        ? `A reçu un abonnement (${tier}) !`
                        : `Nouvel abonnement (${tier}) !`;
                    if (onStreamEvent) onStreamEvent(payloadEvent);
                    break;

                // 🔍 Cas 3 : Abonnements Offerts (En masse ou à l'unité)
                case 'channel.subscription.gift':
                    console.log(`[EventSub] Alerte Cadeau d'abonnement de ${event.user_name}`);
                    payloadEvent.type = 'sub'; // Conserve la couleur thématique des Subs
                    const totalGifts = event.total || 1;
                    payloadEvent.detail_text = totalGifts > 1
                        ? `A offert ${totalGifts} abonnements à la communauté !`
                        : `A offert un abonnement à un spectateur !`;
                    if (onStreamEvent) onStreamEvent(payloadEvent);
                    break;

                // 🔍 Cas 4 : Envoi de Bits (Cheers)
                case 'channel.cheer':
                    console.log(`[EventSub] Alerte Cheer de ${event.user_name}`);
                    payloadEvent.type = 'cheer'; // Couleur Rose (#ff007f) dans style.css
                    payloadEvent.detail_text = `A envoyé ${event.bits} Bits ! ${event.message ? `"${event.message}"` : ''}`;
                    if (onStreamEvent) onStreamEvent(payloadEvent);
                    break;
            }
        }
    });

    ws.on('close', (code) => {
        console.log(`[EventSub] Déconnecté de Twitch (Code: ${code}). Tentative de reconnexion dans 15 secondes...`);
        setTimeout(() => connect(config, onStreamEvent), 15000);
    });

    ws.on('error', (err) => {
        console.error("[EventSub] Erreur sur le WebSocket :", err.message);
    });
}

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

async function subscribeToEvent(sessionId, userId, type, version = '1') {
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
                'Client-ID': clientId,
                'Authorization': `Bearer ${twitchTokens.access_token}`,
                'Content-Type': 'application/json'
            }
        });
        console.log(`[EventSub] Abonnement réussi au type : ${type}`);
    } catch (err) {
        // Optionnel : On filtre si l'abonnement existe déjà pour ne pas polluer les logs
        console.error(`[EventSub] Échec de l'abonnement à ${type} :`, err.response?.data?.message || err.message);
    }
}

function disconnect() {
    if (ws) {
        ws.close();
        ws = null;
    }
}

module.exports = { connect, disconnect };
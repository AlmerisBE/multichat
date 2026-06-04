const WebSocket = require('ws');
const axios = require('axios');
const db = require('../../core/DatabaseManager');

let ws = null;
let twitchTokens = null;
const clientId = process.env.TWITCH_CLIENT_ID;

// Variable locale pour stocker la passerelle vers le serveur
let updateOnAirStatus = null; 

async function connect(config, onStreamEvent, onAirCallback) {
    if (!config.enabled || !config.useOAuth) return;

    // On mémorise la fonction fournie par le serveur
    updateOnAirStatus = onAirCallback;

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
                
                // 🔥 NOUVEAUX : Abonnements au statut du flux (En ligne / Hors ligne)
                subscribeToEvent(sessionId, userId, 'stream.online', '1');
                subscribeToEvent(sessionId, userId, 'stream.offline', '1');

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
                username: event.user_name || event.user_login || 'Système',
                timestamp: Date.now()
            };

            switch (eventType) {
                // 🔴 CAS UNIQUE : Le stream démarre sur OBS
                case 'stream.online':
                    console.log("🔴 [EventSub] Twitch détecte que le flux est EN LIGNE !");
                    payloadEvent.type = 'live_online';
                    payloadEvent.detail_text = "Début de la diffusion en direct !";
                    
                    // On prévient le serveur qui réveillera YouTube
                    if (updateOnAirStatus) updateOnAirStatus(true);
                    if (onStreamEvent) onStreamEvent(payloadEvent);
                    break;

                // ⚫ CAS UNIQUE : Le stream s'arrête sur OBS
                case 'stream.offline':
                    console.log("⚫ [EventSub] Twitch détecte que le flux est HORS LIGNE.");
                    payloadEvent.type = 'live_offline';
                    payloadEvent.detail_text = "Fin de la diffusion en direct.";
                    
                    // On prévient le serveur qui endormira YouTube
                    if (updateOnAirStatus) updateOnAirStatus(false);
                    if (onStreamEvent) onStreamEvent(payloadEvent);
                    break;

                // 🔍 Cas 1 : Points de chaîne
                case 'channel.channel_points_custom_reward_redemption.add':
                    console.log(`[EventSub] Alerte Points de Chaîne de ${event.user_name}`);
                    payloadEvent.type = 'redeem'; 
                    payloadEvent.detail_text = `Récompense : ${event.reward.title}`;
                    if (onStreamEvent) onStreamEvent(payloadEvent);
                    break;

                // 🔍 Cas 2 : Abonnements
                case 'channel.subscribe':
                    console.log(`[EventSub] Alerte Abonnement de ${event.user_name}`);
                    payloadEvent.type = 'sub'; 
                    const tier = event.tier === 'Prime' ? 'Prime' : `Tier ${event.tier / 1000}`;
                    payloadEvent.detail_text = event.is_gift 
                        ? `A reçu un abonnement (${tier}) !`
                        : `Nouvel abonnement (${tier}) !`;
                    if (onStreamEvent) onStreamEvent(payloadEvent);
                    break;

                // 🔍 Cas 3 : Abonnements Offerts
                case 'channel.subscription.gift':
                    console.log(`[EventSub] Alerte Cadeau d'abonnement de ${event.user_name}`);
                    payloadEvent.type = 'sub'; 
                    const totalGifts = event.total || 1;
                    payloadEvent.detail_text = totalGifts > 1
                        ? `A offert ${totalGifts} abonnements à la communauté !`
                        : `A offert un abonnement à un spectateur !`;
                    if (onStreamEvent) onStreamEvent(payloadEvent);
                    break;

                // 🔍 Cas 4 : Envoi de Bits (Cheers)
                case 'channel.cheer':
                    console.log(`[EventSub] Alerte Cheer de ${event.user_name}`);
                    payloadEvent.type = 'cheer'; 
                    payloadEvent.detail_text = `A envoyé ${event.bits} Bits ! ${event.message ? `"${event.message}"` : ''}`;
                    if (onStreamEvent) onStreamEvent(payloadEvent);
                    break;
            }
        }
    });

    ws.on('close', (code) => {
        console.log(`[EventSub] Déconnecté de Twitch (Code: ${code}). Tentative de reconnexion dans 15 secondes...`);
        setTimeout(() => connect(config, onStreamEvent, updateOnAirStatus), 15000);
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
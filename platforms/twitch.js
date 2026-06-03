const tmi = require('tmi.js');
const axios = require('axios');
const db = require('../core/database');
const twitchEventSub = require('./twitch-eventsub'); // S'occupe d'EventSub localement

let client = null;
let twitchTokens = null;

const clientId = process.env.TWITCH_CLIENT_ID;
const clientSecret = process.env.TWITCH_CLIENT_SECRET;
const redirectUri = 'https://multichat.home.almeris.net/auth/twitch/callback';

async function init(platformConfig) {
    if (!platformConfig.useOAuth) return true;
    if (!clientId || !clientSecret) {
        console.error("[Twitch] Erreur : TWITCH_CLIENT_ID ou SECRET manquant dans le .env");
        return false;
    }
    try {
        twitchTokens = await db.getTokens('twitch');
        if (twitchTokens) {
            console.log("[Twitch] Jetons OAuth persistants chargés depuis la base de données.");
            return true;
        }
    } catch (e) {
        console.error("[Twitch] Erreur lors du chargement des jetons Twitch BDD :", e.message);
    }
    return false;
}

function getAuthUrl() {
    if (!clientId) return null;
    const baseUrl = 'https://id.twitch.tv/oauth2/authorize';
    const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'chat:read channel:read:redemptions'
    });
    return `${baseUrl}?${params.toString()}`;
}

async function handleCallback(code) {
    try {
        const response = await axios.post('https://id.twitch.tv/oauth2/token', null, {
            params: {
                client_id: clientId,
                client_secret: clientSecret,
                code: code,
                grant_type: 'authorization_code',
                redirect_uri: redirectUri
            }
        });
        twitchTokens = response.data;
        await db.saveTokens('twitch', twitchTokens);
        console.log("[Twitch] Authentification OAuth réussie et jetons sauvegardés en BDD !");
        return true;
    } catch (error) {
        console.error("[Twitch] Erreur lors de l'échange du code OAuth Twitch :", error.response?.data || error.message);
        return false;
    }
}

function connect(config, onMessage, onMemberListUpdate, onStreamEvent) {
    const channelName = config.channel.toLowerCase().trim();
    
    const tmiConfig = {
        options: { debug: true },
        connection: { reconnect: true, secure: true },
        channels: [channelName]
    };

    if (config.useOAuth && twitchTokens) {
        console.log(`[Twitch] Connexion authentifiée (OAuth) à la chaîne : ${config.channel}`);
        tmiConfig.identity = {
            username: channelName,
            password: `oauth:${twitchTokens.access_token}`
        };
    } else {
        console.log(`[Twitch] Connexion anonyme à la chaîne : ${config.channel}`);
    }

    client = new tmi.client(tmiConfig);

    // 💬 ÉCOUTEUR DE MESSAGES STANDARD + DÉTECTION DES RECOMPENSES DE POINTS
    client.on('message', (channel, tags, message, self) => {
        if (self) return;
        const author = tags['display-name'] || tags.username;
        if (onMemberListUpdate) onMemberListUpdate('twitch', [author]);

        // --- VERIFICATION RECOMPENSE DE POINTS (REDEEM) ---
        // Si le tag 'custom-reward-id' existe, c'est que ce message est un redeem !
        if (tags['custom-reward-id'] && onStreamEvent) {
            onStreamEvent({
                platform: 'twitch',
                type: 'redeem',
                username: author,
                // On essaie d'attraper le nom de la récompense s'il est dispo, sinon on met un texte générique
                detail_text: `A activé une récompense : "${message}"`, 
                timestamp: Date.now()
            });
            // On peut s'arrêter là si on ne veut pas que la récompense s'affiche AUSSI comme un message de chat normal
            return; 
        }

        // --- MESSAGE CHAT STANDARD ---
        onMessage({
            platform: 'twitch',
            author: author,
            text: message,
            color: tags.color || '#6441A5',
            timestamp: Date.now()
        });
    });

    // 👥 ÉCOUTEUR DE JOINS (Spectateurs)
    client.on('join', (channel, username, self) => {
        if (self) return;
        if (onMemberListUpdate) onMemberListUpdate('twitch', [username]);
    });

    // ==========================================================================
    // 🔔 NOUVEAU : CAPTEURS D'ÉVÉNEMENTS POUR L'INTERFACE /ACTIVITY
    // ==========================================================================
    if (onStreamEvent) {
        
        // 1. Nouvel Abonnement (Premier mois ou sub non cumulé)
        client.on('subscription', (channel, username, method, message, userstate) => {
            const plan = method.plan === 'Prime' ? 'Twitch Prime' : `Tier ${method.plan / 1000}`;
            onStreamEvent({
                platform: 'twitch',
                type: 'sub',
                username: username,
                detail_text: `Nouvel abonnement (${plan})`,
                timestamp: Date.now()
            });
        });

        // 2. Renouvellement d'Abonnement (Resub mensuel)
        client.on('resub', (channel, username, months, message, userstate, methods) => {
            const cumulativeMonths = userstate['msg-param-cumulative-months'] || months;
            onStreamEvent({
                platform: 'twitch',
                type: 'sub',
                username: username,
                detail_text: `Abonné depuis ${cumulativeMonths} mois !`,
                timestamp: Date.now()
            });
        });

        // 3. Abonnement Offert (Sub Gift)
        client.on('subgift', (channel, username, recipient, method, userstate) => {
            onStreamEvent({
                platform: 'twitch',
                type: 'sub_gift',
                username: username,
                detail_text: `a offert un abonnement à ${recipient}`,
                timestamp: Date.now()
            });
        });

        // 4. Envoi de Bits (Cheer)
        client.on('cheer', (channel, userstate, message) => {
            const username = userstate['display-name'] || userstate.username;
            const bits = userstate.bits;
            onStreamEvent({
                platform: 'twitch',
                type: 'cheer',
                username: username,
                detail_text: `A envoyé ${bits} Bits !`,
                timestamp: Date.now()
            });
        });

        // 5. Utilisation de Points de Chaîne (Redeem)
        client.on('redeem', (channel, username, rewardType, tags, message) => {
            //tags.reward contient des infos plus précises si besoin (nom de la récompense)
            onStreamEvent({
                platform: 'twitch',
                type: 'redeem',
                username: username,
                detail_text: `Récompense : ${rewardType}`,
                timestamp: Date.now()
            });
        });
    }

    // ==========================================================================
    // 🔌 ENCAPSULATION : ALLUMAGE AUTOMATIQUE D'EVENTSUB
    // ==========================================================================
    if (config.useOAuth && onStreamEvent) {
        console.log("[Twitch] Initialisation conjointe du canal EventSub de l'application...");
        twitchEventSub.connect(config, onStreamEvent);
    }

    client.connect().catch(err => console.error("[Twitch] Erreur de connexion IRC :", err.message));
}

function sendMessage(text, channel) {
    if (client && client.readyState() === "OPEN") {
        client.say(channel, text).catch(err => console.error("[Twitch] Échec envoi message :", err));
    } else {
        console.error("[Twitch] Impossible d'envoyer le message, client non connecté.");
    }
}

function disconnect() {
    twitchEventSub.disconnect(); // Coupe proprement le WebSocket EventSub
    if (client) {
        client.disconnect();
        client = null;
        console.log("[Twitch] Module déconnecté.");
    }
}

module.exports = { init, getAuthUrl, handleCallback, connect, disconnect, sendMessage };
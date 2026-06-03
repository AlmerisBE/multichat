const tmi = require('tmi.js');
const axios = require('axios');
const db = require('../core/database');

let client = null;
let twitchTokens = null;

// Variables pour l'application Twitch (générées dans la console Dev)
const clientId = process.env.TWITCH_CLIENT_ID;
const clientSecret = process.env.TWITCH_CLIENT_SECRET;
const redirectUri = 'https://multichat.home.almeris.net/auth/twitch/callback';

/**
 * Initialise le module Twitch et cherche des jetons existants en BDD
 */
async function init(platformConfig) {
    if (!platformConfig.useOAuth) {
        return true; // En mode anonyme, pas besoin de jetons
    }

    if (!clientId || !clientSecret) {
        console.error("[Twitch] Erreur : TWITCH_CLIENT_ID ou SECRET manquant dans le .env");
        return false;
    }

    try {
        // Chargement des jetons persistants depuis SQLite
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

/**
 * Génère l'URL d'autorisation Twitch
 */
function getAuthUrl() {
    if (!clientId) return null;

    const baseUrl = 'https://id.twitch.tv/oauth2/authorize';
    
    // Configuration des paramètres d'URL de manière sécurisée
    const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        // On sépare les permissions par un espace propre, URLSearchParams se chargera de l'encodage parfait (+ ou %20)
        scope: 'chat:read'
    });

    return `${baseUrl}?${params.toString()}`;
}

/**
 * Échange le code temporaire de Twitch contre les jetons définitifs
 */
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
        
        // Sauvegarde physique dans le fichier SQLite du NAS
        await db.saveTokens('twitch', twitchTokens);
        console.log("[Twitch] Authentification OAuth réussie et jetons sauvegardés en BDD !");
        return true;
    } catch (error) {
        console.error("[Twitch] Erreur lors de l'échange du code OAuth Twitch :", error.response?.data || error.message);
        return false;
    }
}

/**
 * Connexion au Chat (Anonyme ou Authentifiée)
 */
function connect(config, onMessage, onMemberListUpdate) {
    const channelName = config.channel.toLowerCase().trim();
    
    // Configuration de base du client TMI
    const tmiConfig = {
        options: { debug: false }, // Passez à true ici si vous voulez voir le dialogue IRC brut
        connection: { reconnect: true, secure: true },
        channels: [channelName]
    };

    // Si l'OAuth est activé et qu'on a des jetons, on s'identifie auprès du serveur IRC de Twitch
    if (config.useOAuth && twitchTokens) {
        console.log(`[Twitch] Connexion authentifiée (OAuth) à la chaîne : ${config.channel}`);
        tmiConfig.identity = {
            username: channelName, // Votre nom d'utilisateur Twitch
            password: `oauth:${twitchTokens.access_token}` // Le jeton d'accès sert de mot de passe IRC
        };
    } else {
        console.log(`[Twitch] Connexion anonyme à la chaîne : ${config.channel}`);
    }

    client = new tmi.client(tmiConfig);

    // ==========================================================================
    // 💬 UN UNIQUE ÉCOUTEUR DE MESSAGE (FUSIONNÉ ET PROPRE)
    // ==========================================================================
    client.on('message', (channel, tags, message, self) => {
        if (self) return; // Ignore nos propres messages

        const author = tags['display-name'] || tags.username;

        // 1. Anticipation /users : On capture l'auteur pour mettre à jour la liste des spectateurs
        if (onMemberListUpdate) {
            onMemberListUpdate('twitch', [author]);
        }

        // 2. Envoi du message à l'interface de discussion (Socket.io)
        onMessage({
            platform: 'twitch',
            author: author,
            text: message,
            color: tags.color || '#6441A5',
            timestamp: Date.now()
        });
    });

    // Écoute des utilisateurs qui rejoignent physiquement le chat
    client.on('join', (channel, username, self) => {
        if (self) return;
        if (onMemberListUpdate) {
            onMemberListUpdate('twitch', [username]);
        }
    });

    // Connexion finale au serveur de Twitch
    client.connect().catch(err => console.error("[Twitch] Erreur de connexion IRC :", err.message));
}

/**
 * Permmettra d'envoyer un message sur le chat (Anticipation Étape 2)
 */
function sendMessage(text, channel) {
    if (client && client.readyState() === "OPEN") {
        client.say(channel, text).catch(err => console.error("[Twitch] Échec envoi message :", err));
    } else {
        console.error("[Twitch] Impossible d'envoyer le message, client non connecté.");
    }
}

function disconnect() {
    if (client) {
        client.disconnect();
        client = null;
        console.log("[Twitch] Module déconnecté.");
    }
}

module.exports = { init, getAuthUrl, handleCallback, connect, disconnect, sendMessage };
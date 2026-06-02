const tmi = require('tmi.js');

let client = null;

/**
 * Initialise et connecte le module Twitch
 * @param {Object} config - Extrait de config.json (contient le nom de la chaîne)
 * @param {Function} onMessage - Le callback du script principal (dispatchMessage)
 */
function connect(config, onMessage) {
    console.log(`[Twitch] Module activé pour la chaîne : ${config.channel}`);

    // Configuration du client Twitch en mode anonyme (lecture seule)
    client = new tmi.Client({
        options: { debug: false },
        connection: {
            reconnect: true,
            secure: true
        },
        channels: [config.channel]
    });

    // Connexion au serveur de chat Twitch (IRC)
    client.connect()
        .then(() => console.log(`[Twitch] Connecté avec succès au chat de ${config.channel}`))
        .catch(err => console.error('[Twitch] Erreur de connexion initialisation:', err));

    // Écoute des messages du chat
    client.on('message', (channel, tags, message, self) => {
        // Sécurité : ignorer les messages du bot lui-même s'il y en a un
        if (self) return;

        // Extraction de la couleur de l'utilisateur (optionnel, mais sympa pour le CSS !)
        const userColor = tags['color'] || '#9146FF'; // Violet Twitch par défaut

        // Standardisation du message pour le chef d'orchestre (server.js)
        const messageStandardise = {
            platform: 'twitch',
            author: tags['display-name'] || tags['username'],
            text: message,
            color: userColor,
            timestamp: Date.now()
        };

        // Envoi du message standardisé au script principal
        onMessage(messageStandardise);
    });
}

/**
 * Déconnecte proprement le client Twitch lors de l'arrêt du serveur
 */
function disconnect() {
    if (client) {
        client.disconnect()
            .then(() => console.log('[Twitch] Déconnecté proprement.'))
            .catch(err => console.error('[Twitch] Erreur lors de la déconnexion:', err));
    }
}

// Exportation des fonctions selon le contrat de notre architecture
module.exports = { connect, disconnect };
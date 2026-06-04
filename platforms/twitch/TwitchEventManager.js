const tmi = require('tmi.js');
const twitchEventSub = require('./twitch-eventsub');

class TwitchEventManager {
    /**
     * @param {Object} config - Configuration du module
     * @param {Object} authManager - Instance du gestionnaire de jetons
     * @param {Function} eventEmitterCallback - Passerelle pour faire remonter les événements vers TwitchPlatform
     */
    constructor(config, authManager, eventEmitterCallback) {
        this.config = config;
        this.auth = authManager;
        this.emitToPlatform = eventEmitterCallback; // Format: (type, data)
        this.client = null;
    }

    start() {
        const channelName = this.config.channelId.toLowerCase().trim();
        const tmiConfig = {
            options: { debug: false },
            connection: { reconnect: true, secure: true },
            channels: [channelName]
        };

        // Extraction sécurisée du token depuis l'infrastructure OAuth isolée
        if (this.config.useOAuth && this.auth.tokens) {
            console.log(`[TWITCH-EVENTS] Liaison IRC authentifiée à la chaîne : ${channelName}`);
            tmiConfig.identity = {
                username: channelName,
                password: `oauth:${this.auth.tokens.access_token}`
            };
        } else {
            console.log(`[TWITCH-EVENTS] Liaison IRC anonyme à la chaîne : ${channelName}`);
        }

        this.client = new tmi.client(tmiConfig);

        // 💬 ÉCOUTE DU CHAT IRC TRADITIONNEL
        this.client.on('message', (channel, tags, message, self) => {
            if (self) return;
            const author = tags['display-name'] || tags.username;

            // Notification de présence
            this.emitToPlatform('members', [author]);

            // Détection des récompenses de points de chaîne (si configurées en IRC)
            if (tags['custom-reward-id']) {
                this.emitToPlatform('event', { type: 'redeem', username: author, detail_text: `A activé une récompense : "${message}"` });
                return;
            }

            // Message de chat standardisé
            this.emitToPlatform('message', { author, text: message, color: tags.color || '#6441A5' });
        });

        this.client.on('join', (channel, username, self) => {
            if (!self) this.emitToPlatform('members', [username]);
        });

        // 🔌 ALLUMAGE AUTOMATIQUE DES WEBSOCKETS EVENTSUB
        if (this.config.useOAuth) {
            twitchEventSub.connect(
                this.config,
                (ev) => this.emitToPlatform('event', { type: ev.type, username: ev.username, detail_text: ev.detail_text }),
                () => this.emitToPlatform('rollback', null)
            );
        }

        this.client.connect().catch(err => console.error("[TWITCH-EVENTS] Erreur de connexion IRC :", err.message));
    }

    sendChatMessage(text) {
        const channelName = this.config.channelId.toLowerCase().trim();
        if (this.client && this.client.readyState() === "OPEN") {
            this.client.say(channelName, text).catch(e => console.error("[TWITCH-EVENTS] Échec say :", e));
        }
    }

    stop() {
        twitchEventSub.disconnect();
        if (this.client) {
            this.client.disconnect();
            this.client = null;
            console.log("[TWITCH-EVENTS] Flux d'écoute fermés avec succès.");
        }
    }
}

module.exports = TwitchEventManager;
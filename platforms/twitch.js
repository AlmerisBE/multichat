const BasePlatform = require('../core/BasePlatform');
const tmi = require('tmi.js');
const axios = require('axios');
const express = require('express');
const db = require('../core/database');
const twitchEventSub = require('./twitch-eventsub');

class TwitchPlatform extends BasePlatform {
    constructor(config) {
        super('twitch', config);
        this.client = null;
        this.twitchTokens = null;
        
        // Clés d'API Google/Twitch stockées au niveau de l'instance
        this.clientId = process.env.TWITCH_CLIENT_ID;
        this.clientSecret = process.env.TWITCH_CLIENT_SECRET;
        this.redirectUri = 'https://multichat.home.almeris.net/auth/twitch/callback';
        
        // Initialisation du routeur Express privé du module
        this.router = express.Router();
        this._setupRouter();
    }

    /**
     * Initialisation des jetons d'accès persistants depuis SQLite
     */
    async init() {
        if (!this.config.useOAuth) return true;

        if (!this.clientId || !this.clientSecret) {
            console.error("[TWITCH] Erreur : TWITCH_CLIENT_ID ou SECRET manquant dans le .env");
            return false;
        }

        try {
            this.twitchTokens = await db.getTokens('twitch');
            if (this.twitchTokens) {
                console.log("[TWITCH] Jetons OAuth persistants chargés depuis la base de données.");
                return true;
            }
        } catch (e) {
            console.error("[TWITCH] Erreur lors du chargement des jetons Twitch BDD :", e.message);
        }

        return false;
    }

    /**
     * Génère l'URL d'authentification unique
     */
    getAuthUrl() {
        if (!this.clientId) return null;
        const baseUrl = 'https://id.twitch.tv/oauth2/authorize';
        const params = new URLSearchParams({
            client_id: this.clientId,
            redirect_uri: this.redirectUri,
            response_type: 'code',
            scope: 'chat:read channel:read:redemptions channel:read:subscriptions channel:read:cheers bits:read channel:read:stream_key'
        });
        return `${baseUrl}?${params.toString()}`;
    }

    /**
     * Échange le code temporaire contre des Tokens d'accès longue durée
     */
    async handleCallback(code) {
        try {
            const response = await axios.post('https://id.twitch.tv/oauth2/token', null, {
                params: {
                    client_id: this.clientId,
                    client_secret: this.clientSecret,
                    code: code,
                    grant_type: 'authorization_code',
                    redirect_uri: this.redirectUri
                }
            });
            this.twitchTokens = response.data;
            await db.saveTokens('twitch', this.twitchTokens);
            console.log("[TWITCH] Authentification OAuth réussie et jetons sauvegardés en BDD !");
            return true;
        } catch (error) {
            console.error("[TWITCH] Erreur lors de l'échange du code OAuth Twitch :", error.response?.data || error.message);
            return false;
        }
    }

    /**
     * Connexion au réseau passif de Twitch (IRC & EventSub WebSockets)
     */
    connect() {
        const channelName = this.config.channelId.toLowerCase().trim();
        
        const tmiConfig = {
            options: { debug: false }, // debug true passé à false pour nettoyer la console
            connection: { reconnect: true, secure: true },
            channels: [channelName]
        };

        if (this.config.useOAuth && this.twitchTokens) {
            console.log(`[TWITCH] Connexion authentifiée (OAuth) à la chaîne : ${channelName}`);
            tmiConfig.identity = {
                username: channelName,
                password: `oauth:${this.twitchTokens.access_token}`
            };
        } else {
            console.log(`[TWITCH] Connexion anonyme à la chaîne : ${channelName}`);
        }

        this.client = new tmi.client(tmiConfig);

        // 💬 ÉCOUTEUR DE MESSAGES STANDARD + DÉTECTION DES RECOMPENSES DE POINTS
        this.client.on('message', (channel, tags, message, self) => {
            if (self) return;
            const author = tags['display-name'] || tags.username;
            
            // Mise à jour de présence instantanée envoyée à l'orchestrateur
            this.emitMemberList([author]);

            // --- VERIFICATION RECOMPENSE DE POINTS (REDEEM) ---
            if (tags['custom-reward-id']) {
                this.emitEvent('redeem', author, `A activé une récompense : "${message}"`);
                return; 
            }

            // --- MESSAGE CHAT STANDARD ---
            this.emitMessage(author, message, tags.color || '#6441A5');
        });

        // 👥 ÉCOUTEUR DE JOINS (Spectateurs)
        this.client.on('join', (channel, username, self) => {
            if (self) return;
            this.emitMemberList([username]);
        });

        // ==========================================================================
        // 🔌 ENCAPSULATION : ALLUMAGE AUTOMATIQUE D'EVENTSUB WEBSOCKETS
        // ==========================================================================
        if (this.config.useOAuth) {
            console.log("[TWITCH] Initialisation conjointe du canal EventSub de l'application...");
            
            // On passe un dispatcher local anonyme pour mapper EventSub sur notre architecture de classe
            const localEventDispatcher = (event) => {
                this.emitEvent(event.type, event.username, event.detail_text);
            };

            // On passe un callback pour le rollback d'urgence asynchrone
            const localRollbackDispatcher = () => {
                this.emitRollback();
            };

            twitchEventSub.connect(this.config, localEventDispatcher, localRollbackDispatcher);
        }

        this.client.connect().catch(err => console.error("[TWITCH] Erreur de connexion IRC :", err.message));
    }

    /**
     * Envoi d'un message vers le chat Twitch (Modération, Annonces)
     */
    sendMessage(text) {
        const channelName = this.config.channelId.toLowerCase().trim();
        if (this.client && this.client.readyState() === "OPEN") {
            this.client.say(channelName, text).catch(err => console.error("[TWITCH] Échec envoi message :", err));
        } else {
            console.error("[TWITCH] Impossible d'envoyer le message, client IRC non connecté.");
        }
    }

    /**
     * Arrêt propre lors d'une déconnexion forcée
     */
    disconnect() {
        twitchEventSub.disconnect(); 
        if (this.client) {
            this.client.disconnect();
            this.client = null;
            console.log("[TWITCH] Module déconnecté.");
        }
    }

    /**
     * 🛣️ CONFIGURATION DES ROUTES EXPRESS INTERNES (OAuth)
     * @private
     */
    _setupRouter() {
        // Route : https://multichat.home.almeris.net/auth/twitch/callback
        this.router.get('/callback', async (req, res) => {
            const code = req.query.code;
            try {
                const success = await this.handleCallback(code);
                if (success) {
                    res.send("Authentification réussie ! Vos nouveaux Scopes sont enregistrés. Vous pouvez fermer cette fenêtre.");
                    
                    // Réinitialisation et reconnexion en direct sans exiger le reboot du conteneur Docker !
                    this.disconnect();
                    this.connect();
                } else {
                    res.status(400).send("Échec de l'authentification.");
                }
            } catch (e) {
                res.status(500).send("Erreur callback : " + e.message);
            }
        });

        // Route : https://multichat.home.almeris.net/auth/twitch/force
        this.router.get('/force', async (req, res) => {
            try {
                // Nettoyage de l'ancien token en base SQLite
                await new Promise((resolve, reject) => {
                    const sqlite3 = require('sqlite3').verbose();
                    const path = require('path');
                    const dbConnection = new sqlite3.Database(path.join(__dirname, '../data/multichat.db'));
                    dbConnection.run(`DELETE FROM oauth_tokens WHERE platform = 'twitch'`, (err) => {
                        dbConnection.close();
                        if (err) reject(err); else resolve();
                    });
                });

                this.twitchTokens = null; 
                const newUrl = this.getAuthUrl();
                if (newUrl) {
                    console.log("[TWITCH] Redirection vers le renouvellement des Scopes EventSub.");
                    res.redirect(newUrl);
                } else {
                    res.status(500).send("Impossible de générer l'URL de redirection.");
                }
            } catch (e) {
                res.status(500).send("Erreur Force : " + e.message);
            }
        });
    }
}

module.exports = TwitchPlatform;
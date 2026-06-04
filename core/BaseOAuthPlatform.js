const BasePlatform = require('./BasePlatform');
const express = require('express');
const db = require('./DatabaseManager');

class BaseOAuthPlatform extends BasePlatform {
    constructor(name, config, oauthOptions) {
        super(name, config);
        this.tokens = null;
        
        // Configuration normalisée
        this.clientId = oauthOptions.clientId;
        this.clientSecret = oauthOptions.clientSecret;
        this.redirectUri = oauthOptions.redirectUri;
        this.authEndpoint = oauthOptions.authEndpoint;
        this.tokenEndpoint = oauthOptions.tokenEndpoint;

        // Routeur Express automatique
        this.router = express.Router();
        this._setupBaseRouter();
    }

    /**
     * Initialisation commune : Chargement des jetons persistants depuis la BDD
     */
    async init() {
        if (!this.config.useOAuth) return true;

        if (!this.clientId || !this.clientSecret) {
            console.error(`[${this.name.toUpperCase()}] Erreur : Client ID ou Secret manquant dans le .env`);
            return false;
        }

        try {
            this.tokens = await db.getTokens(this.name);
            if (this.tokens) {
                console.log(`[${this.name.toUpperCase()}] Jetons OAuth persistants chargés depuis la base de données.`);
                this._applyCredentials(); // Méthode spécifique à surcharger (ex: pour Google API)
                return true;
            }
        } catch (e) {
            console.error(`[${this.name.toUpperCase()}] Erreur lors du chargement des jetons BDD :`, e.message);
        }

        return false;
    }

    /**
     * Surchargé par l'enfant si un SDK (comme Google API) nécessite une configuration interne immédiate
     */
    _applyCredentials() {}

    /**
     * Déclenchement automatique du cycle de rafraîchissement ou reconnexion
     */
    async handleCallback(code) {
        throw new Error(`[${this.name.toUpperCase()}] La méthode handleCallback(code) doit être implémentée par l'enfant.`);
    }

    /**
     * Génération de l'URL d'autorisation par défaut
     */
    getAuthUrl() {
        throw new Error(`[${this.name.toUpperCase()}] La méthode getAuthUrl() doit être implémentée par l'enfant.`);
    }

    /**
     * 🛣️ Configuration automatique des routes Express pour toutes les plateformes
     * @private
     */
    _setupBaseRouter() {
        // Route de retour : /auth/twitch/callback ou /auth/youtube/callback
        this.router.get('/callback', async (req, res) => {
            const code = req.query.code;
            try {
                const success = await this.handleCallback(code);
                if (success) {
                    res.send(`Authentification ${this.name.toUpperCase()} réussie ! Vous pouvez fermer cette fenêtre.`);
                    this.onAirSleep(); // Reset des services en cours
                    if (this.isOnAir) this.onAirWakeUp(); // Relance si le stream est actif
                } else {
                    res.status(400).send("Échec de l'authentification.");
                }
            } catch (e) {
                res.status(500).send("Erreur de callback OAuth : " + e.message);
            }
        });

        // Route de nettoyage forcé : /auth/twitch/force ou /auth/youtube/force
        this.router.get('/force', async (req, res) => {
            try {
                // 🧼 Appel à notre nouvelle fonction asynchrone centralisée
                await db.deleteTokens(this.name);
                
                this.tokens = null; // Reset de la mémoire vive de l'instance
                
                const url = this.getAuthUrl();
                if (url) {
                    res.redirect(url);
                } else {
                    res.status(500).send("Impossible de générer l'URL d'authentification.");
                }
            } catch (e) {
                res.status(500).send("Erreur lors de la réinitialisation : " + e.message);
            }
        });
    }
}

module.exports = BaseOAuthPlatform;
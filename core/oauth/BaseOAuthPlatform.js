const BasePlatform = require('../platforms/BasePlatform');
const express = require('express');
const path = require('path');
const Logger = require('../utils/Logger');

class BaseOAuthPlatform extends BasePlatform {
    constructor(name, config, context, oauthOptions) {
        super(name, config, context);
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
     * Initialisation structurelle des variables d'environnement au boot du serveur
     */
    async init() {
        if (!this.config.useOAuth) return true;

        if (!this.clientId || !this.clientSecret) {
            Logger.error(`[${this.name.toUpperCase()}] Erreur : Client ID ou Secret manquant dans le .env`);
            return false;
        }
        return true;
    }

    /**
     * 👤 CHARGEMENT DYNAMIQUE : Injecte les jetons persistants propres à l'utilisateur connecté
     * @param {number} userId 
     * @returns {Promise<boolean>}
     */
    async loadUserCredentials(userId) {
        if (!this.config.useOAuth) return true;
        try {
            this.tokens = await this.context.db.getTokens(userId, this.name);
            if (this.tokens) {
                Logger.info(`[${this.name.toUpperCase()}] Jetons OAuth chargés pour l'utilisateur ID: ${userId}`);
                this._applyCredentials(); // Méthode spécifique à surcharger (ex: pour Google API)
                return true;
            }
        } catch (e) {
            Logger.error(`[${this.name.toUpperCase()}] Erreur lors du chargement des jetons BDD (User: ${userId}) :`, e.message);
        }
        return false;
    }

    _applyCredentials() {}
    async handleCallback(code, userId) { throw new Error("Méthode non implémentée."); }
    getAuthUrl() { throw new Error("Méthode non implémentée."); }

    /**
     * @private
     */
    _setupBaseRouter() {
        this.router.get('/callback', async (req, res) => {
            const code = req.query.code;
            if (!req.session || !req.session.userId) {
                return res.status(401).send("Session Focal expirée ou invalide. Veuillez vous reconnecter.");
            }
            try {
                const userId = req.session.userId;
                const success = await this.handleCallback(code, userId);
                
                if (success) {
                    // ⚡ On notifie le PlatformManager de recharger les droits du bon utilisateur
                    this.emit('oauth_success', userId);
                    return res.sendFile(path.join(__dirname, '../../public/oauth-success.html'));
                } else {
                    return res.status(400).send("Échec de l'authentification OAuth.");
                }
            } catch (e) {
                return res.status(500).send("Erreur de callback OAuth : " + e.message);
            }
        });

        this.router.get('/force', async (req, res) => {
            if (!req.session || !req.session.userId) return res.status(401).send("Non autorisé.");
            try {
                const userId = req.session.userId;
                await this.context.db.deleteTokens(userId, this.name);
                
                // ⚡ On notifie le PlatformManager de couper la machine de cet utilisateur
                this.emit('oauth_force_disconnect', userId); 
                
                const url = this.getAuthUrl();
                if (url) res.redirect(url);
                else res.status(500).send("Impossible de générer l'URL d'authentification.");
            } catch (e) {
                res.status(500).send("Erreur lors de la réinitialisation : " + e.message);
            }
        });
    }
}

module.exports = BaseOAuthPlatform;
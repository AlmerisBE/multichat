const BasePlatform = require('../platforms/BasePlatform');
const crypto = require('crypto');
const express = require('express');
const path = require('path');
const Logger = require('../utils/Logger');
const PlatformRepository = require('../platforms/classes/PlatformRepository');

class BaseOAuthPlatform extends BasePlatform {
    constructor(name, config, context, oauthOptions, userId = null) {
        super(name, config, context, userId);
        this.tokens = null;

        // ⚡ Instanciation du Repository avec le DatabaseManager générique du contexte
        this.platformRepo = new PlatformRepository(this.context.db);

        // Configuration normalisée
        this.clientId = oauthOptions.clientId;
        this.clientSecret = oauthOptions.clientSecret;
        this.redirectUri = oauthOptions.redirectUri;
        this.authEndpoint = oauthOptions.authEndpoint;
        this.tokenEndpoint = oauthOptions.tokenEndpoint;
        this.requireState = Boolean(oauthOptions.requireState);

        // Routeur Express automatique
        this.router = express.Router();
        this._setupBaseRouter();
    }

    async init() {
        if (!this.config.useOAuth) return true;
        if (!this.clientId || !this.clientSecret) {
            Logger.error(`[${this.name.toUpperCase()}] Erreur : Client ID ou Secret manquant dans le .env`);
            return false;
        }
        return true;
    }

    async loadUserCredentials(userId) {
        this.userId = userId;
        if (!this.config.useOAuth) return true;
        try {
            // ⚡ Charge uniquement si les directs sont actifs (is_enabled = 1)
            this.tokens = await this.platformRepo.getTokens(userId, this.name);
            if (this.tokens) {
                Logger.info(`[${this.name.toUpperCase()}] Jetons OAuth chargés pour l'utilisateur ID: ${userId}`);
                this._applyCredentials();
                return true;
            }
        } catch (e) {
            Logger.error(`[${this.name.toUpperCase()}] Erreur lors du chargement des jetons BDD (User: ${userId}) :`, e.message);
        }
        return false;
    }

    /**
     * Charge les identifiants stockés même si les directs sont mis en pause (is_enabled = 0),
     * afin de maintenir les Clips/Shorts de la Régie OBS opérationnels.
     */
    async loadAnyCredentials(userId) {
        this.userId = userId;
        if (!this.config.useOAuth) return true;
        try {
            const getter = typeof this.platformRepo.getStoredTokens === 'function'
                ? this.platformRepo.getStoredTokens.bind(this.platformRepo)
                : this.platformRepo.getTokens.bind(this.platformRepo);
            this.tokens = await getter(userId, this.name);
            if (this.tokens) {
                this._applyCredentials();
                return true;
            }
        } catch (e) {
            Logger.error(`[${this.name.toUpperCase()}] Erreur chargement identifiants média (User: ${userId}) :`, e.message);
        }
        return false;
    }

    async markAuthError(userId, errorCode) {
        const targetUserId = userId || this.userId;
        if (!targetUserId || typeof this.platformRepo.markAuthError !== 'function') return;
        await this.platformRepo.markAuthError(targetUserId, this.name, errorCode);
    }

    _applyCredentials() { }
    async handleCallback(code, userId) { throw new Error("Méthode non implémentée."); }
    getAuthUrl(state = null) { throw new Error("Méthode non implémentée."); }

    generateOAuthState(req) {
        if (!req || !req.session) return null;
        if (!req.session.oauthStates) req.session.oauthStates = {};
        const state = crypto.randomBytes(24).toString('hex');
        req.session.oauthStates[this.name] = state;
        return state;
    }

    _renderCancelledCallbackHtml() {
        return `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Focal - Liaison annulée</title></head>
        <body style="background:#11001a;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center;">
            <div><h3>Autorisation annulée</h3><p>Aucune modification n'a été appliquée. Fermeture...</p></div>
            <script>
                try {
                    if (window.opener && !window.opener.closed && window.opener.appCore) {
                        window.opener.appCore.showToast("Autorisation OAuth annulée.", true);
                    }
                } catch (_) {}
                setTimeout(() => window.close(), 1200);
            </script>
        </body></html>`;
    }

    _setupBaseRouter() {
        this.router.get('/callback', async (req, res) => {
            const code = req.query.code;
            if (!req.session || !req.session.userId) {
                return res.status(401).send("Session Focal expirée ou invalide. Veuillez vous reconnecter.");
            }

            const expectedState = req.session.oauthStates?.[this.name];
            if (expectedState) {
                delete req.session.oauthStates[this.name];
            }

            if (this.requireState || expectedState !== undefined || req.query.state !== undefined) {
                if (!expectedState || !req.query.state || req.query.state !== expectedState) {
                    return res.status(403).send("État OAuth invalide (protection CSRF).");
                }
            }

            if (req.query.error) {
                Logger.warn(`[${this.name.toUpperCase()}-OAUTH] Autorisation refusée par l'utilisateur : ${req.query.error}`);
                return res.status(400).send(this._renderCancelledCallbackHtml());
            }

            if (!code || typeof code !== 'string') {
                return res.status(400).send("Échec de l'authentification OAuth : code d'autorisation manquant.");
            }

            try {
                const userId = req.session.userId;
                const success = await this.handleCallback(code, userId);

                if (success) {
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
                await this.platformRepo.deleteTokens(userId, this.name);

                this.emit('oauth_force_disconnect', userId);

                const state = this.generateOAuthState(req);
                const url = this.getAuthUrl(state);
                if (url) res.redirect(url);
                else res.status(500).send("Impossible de générer l'URL d'authentification.");
            } catch (e) {
                res.status(500).send("Erreur lors de la réinitialisation : " + e.message);
            }
        });
    }
}

module.exports = BaseOAuthPlatform;
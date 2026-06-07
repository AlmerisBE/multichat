const express = require('express');
const path = require('path');
const bcrypt = require('bcrypt');

class RouterManager {
    constructor(context) {
        this.context = context;
        this.router = express.Router();
        this._setupCoreRoutes();
        
        // ⚡ INJECTION : On demande au FeatureManager de brancher ses propres routes
        this.context.featureManager.registerRoutes(this.router, this._isAuthenticated);
    }

    _isAuthenticated = (req, res, next) => {
        if (req.session && req.session.userId) return next();
        res.redirect('/login');
    }

    getRouter() { return this.router; }

    _setupCoreRoutes() {
        this.router.use('/css', express.static(path.join(__dirname, '../public/css')));
        this.router.use('/js', express.static(path.join(__dirname, '../public/js')));
        this.router.use('/components', express.static(path.join(__dirname, '../public/components')));

        this.router.get('/login', (req, res) => res.sendFile(path.join(__dirname, '../public/login.html')));
        this.router.get('/', this._isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/index.html')));
        
        // Authentification
        this.router.post('/api/auth/register', async (req, res) => {
            try { res.json({ success: true, message: "OK", id: await this.context.db.createUser(req.body.username, await bcrypt.hash(req.body.password, 12)) }); } 
            catch (e) { res.status(400).json({ error: "Invalide." }); }
        });

        this.router.post('/api/auth/login', async (req, res) => {
            try {
                const user = await this.context.db.getUserByUsername(req.body.username);
                if (user && await bcrypt.compare(req.body.password, user.password_hash)) {
                    req.session.userId = user.id;
                    req.session.cookie.maxAge = req.body.remember ? 30 * 24 * 60 * 60 * 1000 : null;
                    req.session.save(async () => {
                        await this.context.platforms.initializeUserSession(user.id);
                        res.json({ success: true });
                    });
                    return;
                }
                res.status(401).json({ error: "Identifiants incorrects." });
            } catch (e) { res.status(500).json({ error: e.message }); }
        });

        this.router.post('/api/auth/logout', (req, res) => {
            req.session.destroy(() => { res.clearCookie('connect.sid'); res.json({ success: true }); });
        });

        // Core API Plateformes / OnAir
        this.router.post('/api/onair/toggle', this._isAuthenticated, (req, res) => { 
            const state = this.context.onAirManager.getState(req.session.userId);
            this.context.onAirManager.toggleState(req.session.userId, !state); 
            res.json({ success: true, isOnAir: !state }); 
        });

        this.router.get('/platforms', this._isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/platforms.html')));
        this.router.get('/api/platforms/status/:platform', this._isAuthenticated, async (req, res) => {
            const row = await this.context.db.getPlatformOAuthConfig(req.session.userId, req.params.platform);
            res.json({ hasTokens: !!row?.tokens_json, isEnabled: row?.is_enabled === 1 });
        });
        this.router.post('/api/platforms/toggle', this._isAuthenticated, async (req, res) => {
            await this.context.db.updatePlatformStatus(req.session.userId, req.body.platform, req.body.enabled ? 1 : 0);
            res.json({ success: true });
        });
        this.router.get('/api/platforms/auth-url/:platform', this._isAuthenticated, (req, res) => {
            const inst = this.context.platforms.masterInstances.get(req.params.platform);
            if (inst) res.redirect(inst.oauthManager.getAuthUrl()); else res.status(404).json({ error: "Invalide" });
        });
    }
}
module.exports = RouterManager;
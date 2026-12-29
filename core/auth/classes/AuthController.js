const AuthService = require('./AuthService');

class AuthController {
    constructor(context) {
        this.context = context;
        // ⚡ INSTANCIATION DU SERVICE
        this.authService = new AuthService(context.db);
    }

    _regenerateSession(req) {
        if (!req.session || typeof req.session.regenerate !== 'function') {
            return Promise.resolve();
        }
        return new Promise((resolve, reject) => {
            req.session.regenerate((err) => (err ? reject(err) : resolve()));
        });
    }

    async register(req, res) {
        // Validation basique de surface (Routage HTTP)
        if (req.body.website_url) return res.json({ success: true, message: "OK" });
        if (!req.body.email || !req.body.email.includes('@')) {
            return res.status(400).json({ error: "Une adresse email valide est requise." });
        }

        try {
            const protocol = req.secure || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
            // ⚡ DÉLÉGATION DE LA LOGIQUE MÉTIER AU SERVICE
            await this.authService.registerNewUser(req.body.username, req.body.email, req.body.password, req.headers.host, protocol);
            res.json({ success: true, message: "Email de validation envoyé." });
        } catch (e) {
            const status = e.message.includes("l'envoi de l'email a échoué") ? 500 : 400;
            res.status(status).json({ error: e.message });
        }
    }

    async verifyEmail(req, res) {
        try {
            const userId = await this.authService.verifyEmailToken(req.query.token);
            if (userId) {
                // Destruction de la session HTTP
                req.session.destroy(() => {
                    res.clearCookie('connect.sid');
                    res.redirect('/login?verified=true');
                });
            } else {
                res.status(400).send("Ce lien d'activation est invalide ou a déjà été utilisé.");
            }
        } catch (e) {
            res.status(500).send("Erreur interne lors de la validation : " + e.message);
        }
    }

    async login(req, res) {
        try {
            const user = await this.authService.authenticateUser(req.body.username, req.body.password);

            if (user.is_totp_enabled === 1) {
                req.session.pending2FAUserId = user.id;
                req.session.rememberMe = req.body.remember;
                return res.json({ success: true, requires2FA: true });
            }

            await this._regenerateSession(req);
            req.session.userId = user.id;
            req.session.cookie.maxAge = req.body.remember ? 30 * 24 * 60 * 60 * 1000 : null;
            req.session.save(async () => {
                await this.context.platforms.initializeUserSession(user.id);
                res.json({ success: true, requires2FA: false });
            });
        } catch (e) {
            const status = e.message === "Identifiants incorrects." ? 401 : ((e.message.includes("activé") || e.message.includes("suspendu")) ? 403 : 500);
            res.status(status).json({ error: e.message });
        }
    }

    async login2fa(req, res) {
        const pendingUserId = req.session.pending2FAUserId;
        if (!pendingUserId) return res.status(401).json({ error: "Session expirée. Veuillez vous reconnecter." });
        
        try {
            const rememberMe = req.session.rememberMe;
            const user = await this.authService.verifyTotp(pendingUserId, req.body.token);
            
            await this._regenerateSession(req);
            req.session.userId = user.id;
            req.session.cookie.maxAge = rememberMe ? 30 * 24 * 60 * 60 * 1000 : null;

            delete req.session.pending2FAUserId;
            delete req.session.rememberMe;
            
            req.session.save(async () => {
                await this.context.platforms.initializeUserSession(user.id);
                res.json({ success: true });
            });
        } catch (e) {
            const status = e.message === "Code invalide." ? 401 : (e.message.includes("suspendu") ? 403 : (e.message === "Erreur de configuration A2F." ? 400 : 500));
            res.status(status).json({ error: e.message });
        }
    }

    async forgotPassword(req, res) {
        try {
            const protocol = req.secure || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
            await this.authService.processForgotPassword(req.body.email, req.headers.host, protocol);
            res.json({ success: true });
        } catch (e) { 
            res.status(500).json({ error: e.message }); 
        }
    }

    async resetPassword(req, res) {
        try {
            await this.authService.processResetPassword(req.body.token, req.body.password);
            res.json({ success: true });
        } catch (e) { 
            const status = e.message.includes("invalide") ? 400 : 500;
            res.status(status).json({ error: e.message }); 
        }
    }

    async getPermissions(req, res) {
        try {
            const rbacData = await this.authService.getUserPermissions(req.session.userId);
            res.json(rbacData);
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    logout(req, res) {
        req.session.destroy(() => { res.clearCookie('connect.sid'); res.json({ success: true }); });
    }
}

module.exports = AuthController;
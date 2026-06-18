const bcrypt = require('bcrypt');
const { verify } = require('otplib');
const crypto = require('crypto');
const mailer = require('../../utils/Mailer');
const UserRepository = require('./UserRepository');

class AuthController {
    constructor(context) {
        this.context = context;
        this.userRepo = new UserRepository(context.db);
    }

    async register(req, res) {
        if (req.body.website_url) return res.json({ success: true, message: "OK" });
        if (!req.body.email || !req.body.email.includes('@')) {
            return res.status(400).json({ error: "Une adresse email valide est requise." });
        }

        await this.userRepo.purgeExpiredUnverifiedAccounts();

        const existingEmail = await this.userRepo.getUserByEmail(req.body.email);
        if (existingEmail) {
            return res.status(400).json({ error: "Cette adresse email est déjà associée à un compte existant." });
        }

        let id;
        // ÉTAPE 1 : Création en base de données
        try {
            id = await this.userRepo.createUser(req.body.username, req.body.email, await bcrypt.hash(req.body.password, 12));
        } catch (dbError) {
            // Si ça plante ici, c'est bien un doublon
            return res.status(400).json({ error: "Ce nom d'utilisateur ou cet email est déjà pris." });
        }

        // ÉTAPE 2 : Génération du token et envoi de l'e-mail
        try {
            const verificationToken = crypto.randomBytes(32).toString('hex');
            const expiry = Date.now() + 3600000; // 1 heure

            await this.userRepo.setVerificationToken(id, verificationToken, expiry);
            const protocol = req.secure || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
            const verificationLink = `${protocol}://${req.headers.host}/api/auth/verify-email?token=${verificationToken}`;

            await mailer.sendEmailVerification(req.body.email, verificationLink);
            res.json({ success: true, message: "Email de validation envoyé." });
        } catch (emailError) {
            console.error("[AUTH] Erreur d'envoi d'email lors de l'inscription :", emailError.message);
            // On informe l'utilisateur que le compte existe mais que l'e-mail a échoué
            res.status(500).json({ error: "Votre compte a été créé, mais l'envoi de l'email de validation a échoué. Veuillez contacter l'administrateur." });
        }
    }

    async verifyEmail(req, res) {
        try {
            const userId = await this.userRepo.verifyUserEmail(req.query.token);
            if (userId) {
                // On détruit la session active (s'il y en a une) pour forcer la bascule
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
            const user = await this.userRepo.getUserByUsername(req.body.username);
            if (user && await bcrypt.compare(req.body.password, user.password_hash)) {

                if (user.is_verified !== 1) {
                    return res.status(403).json({ error: "Votre compte n'est pas activé. Veuillez valider votre adresse email via le message reçu." });
                }

                if (user.is_totp_enabled === 1) {
                    req.session.pending2FAUserId = user.id;
                    req.session.rememberMe = req.body.remember;
                    return res.json({ success: true, requires2FA: true });
                }

                req.session.userId = user.id;
                req.session.cookie.maxAge = req.body.remember ? 30 * 24 * 60 * 60 * 1000 : null;
                req.session.save(async () => {
                    await this.context.platforms.initializeUserSession(user.id);
                    res.json({ success: true, requires2FA: false });
                });
                return;
            }
            res.status(401).json({ error: "Identifiants incorrects." });
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    async login2fa(req, res) {
        const pendingUserId = req.session.pending2FAUserId;
        if (!pendingUserId) return res.status(401).json({ error: "Session expirée. Veuillez vous reconnecter." });
        try {
            const user = await this.userRepo.getUserById(pendingUserId);
            if (!user || !user.totp_secret) return res.status(400).json({ error: "Erreur de configuration A2F." });
            const result = await verify({ token: req.body.token, secret: user.totp_secret });
            if (result.valid) {
                req.session.userId = user.id;
                req.session.cookie.maxAge = req.session.rememberMe ? 30 * 24 * 60 * 60 * 1000 : null;

                delete req.session.pending2FAUserId;
                delete req.session.rememberMe;
                req.session.save(async () => {
                    await this.context.platforms.initializeUserSession(user.id);
                    res.json({ success: true });
                });
            } else {
                res.status(401).json({ error: "Code invalide." });
            }
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    async forgotPassword(req, res) {
        try {
            const user = await this.userRepo.getUserByEmail(req.body.email);
            if (!user) return res.json({ success: true });

            const resetToken = crypto.randomBytes(32).toString('hex');
            const tokenExpiry = Date.now() + 3600000;
            await this.userRepo.setResetToken(user.id, resetToken, tokenExpiry);

            const protocol = req.secure || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
            const resetLink = `${protocol}://${req.headers.host}/login?reset_token=${resetToken}`;
            await mailer.sendPasswordReset(user.email, resetLink);
            res.json({ success: true });
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    async resetPassword(req, res) {
        try {
            const user = await this.userRepo.getUserByResetToken(req.body.token);
            if (!user) return res.status(400).json({ error: "Ce lien de réinitialisation est invalide ou a expiré." });
            const newHash = await bcrypt.hash(req.body.password, 12);
            await this.userRepo.updateUserPassword(user.id, newHash);
            await this.userRepo.clearResetToken(user.id);

            res.json({ success: true });
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    async getPermissions(req, res) {
        try {
            const rbacData = await this.userRepo.getUserPermissions(req.session.userId);
            res.json(rbacData);
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    logout(req, res) {
        req.session.destroy(() => { res.clearCookie('connect.sid'); res.json({ success: true }); });
    }
}

module.exports = AuthController;
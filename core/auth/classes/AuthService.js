const bcrypt = require('bcrypt');
const crypto = require('crypto');
const { verify } = require('otplib');
const mailer = require('../../utils/Mailer');
const UserRepository = require('./UserRepository');

class AuthService {
    constructor(dbManager) {
        this.userRepo = new UserRepository(dbManager);
    }

    _resolveBaseUrl(hostUrl, protocol) {
        if (process.env.APP_BASE_URL) {
            return process.env.APP_BASE_URL.replace(/\/+$/, '');
        }
        return `${protocol}://${hostUrl}`;
    }

    _validatePassword(password) {
        if (typeof password !== 'string' || password.length === 0 || Buffer.byteLength(password, 'utf8') > 72) {
            throw new Error("Mot de passe invalide (1 à 72 octets requis).");
        }
    }

    async registerNewUser(username, email, password, hostUrl, protocol) {
        this._validatePassword(password);
        await this.userRepo.purgeExpiredUnverifiedAccounts();
        
        const existingEmail = await this.userRepo.getUserByEmail(email);
        if (existingEmail) throw new Error("Cette adresse email est déjà associée à un compte existant.");

        const hash = await bcrypt.hash(password, 12);
        let id;
        
        try {
            id = await this.userRepo.createUser(username, email, hash);
        } catch (dbError) {
            throw new Error("Ce nom d'utilisateur ou cet email est déjà pris.");
        }

        const verificationToken = crypto.randomBytes(32).toString('hex');
        const expiry = Date.now() + 3600000; // 1 heure
        await this.userRepo.setVerificationToken(id, verificationToken, expiry);

        const baseUrl = this._resolveBaseUrl(hostUrl, protocol);
        const verificationLink = `${baseUrl}/api/auth/verify-email?token=${verificationToken}`;
        
        try {
            await mailer.sendEmailVerification(email, verificationLink);
        } catch (emailError) {
            console.error("[AUTH-SERVICE] Erreur d'envoi d'email :", emailError.message);
            throw new Error("Votre compte a été créé, mais l'envoi de l'email de validation a échoué. Veuillez contacter l'administrateur.");
        }
    }

    async verifyEmailToken(token) {
        return await this.userRepo.verifyUserEmail(token);
    }

    async authenticateUser(username, password) {
        const user = await this.userRepo.getUserByUsername(username);
        if (!user || !(await bcrypt.compare(password, user.password_hash))) {
            throw new Error("Identifiants incorrects.");
        }
        if (user.is_banned === 1) {
            throw new Error("Votre compte a été suspendu.");
        }
        if (user.is_verified !== 1) {
            throw new Error("Votre compte n'est pas activé. Veuillez valider votre adresse email via le message reçu.");
        }
        return user;
    }

    async verifyTotp(userId, token) {
        const user = await this.userRepo.getUserById(userId);
        if (!user || !user.totp_secret) throw new Error("Erreur de configuration A2F.");
        if (user.is_banned === 1) throw new Error("Votre compte a été suspendu.");
        
        const result = await verify({ token: String(token || ''), secret: user.totp_secret });
        const isValid = typeof result === 'object' ? result?.valid === true : Boolean(result);
        if (!isValid) throw new Error("Code invalide.");
        
        return user;
    }

    async processForgotPassword(email, hostUrl, protocol) {
        const user = await this.userRepo.getUserByEmail(email);
        // Si l'utilisateur n'existe pas, on ne fait rien silencieusement (anti-énumération)
        if (!user) return; 

        const resetToken = crypto.randomBytes(32).toString('hex');
        const tokenExpiry = Date.now() + 3600000;
        await this.userRepo.setResetToken(user.id, resetToken, tokenExpiry);

        const baseUrl = this._resolveBaseUrl(hostUrl, protocol);
        const resetLink = `${baseUrl}/login?reset_token=${resetToken}`;
        await mailer.sendPasswordReset(user.email, resetLink);
    }

    async processResetPassword(token, newPassword) {
        this._validatePassword(newPassword);
        const user = await this.userRepo.getUserByResetToken(token);
        if (!user) throw new Error("Ce lien de réinitialisation est invalide ou a expiré.");
        
        const newHash = await bcrypt.hash(newPassword, 12);
        await this.userRepo.updateUserPassword(user.id, newHash);
        await this.userRepo.clearResetToken(user.id);
    }

    async getUserPermissions(userId) {
        return await this.userRepo.getUserPermissions(userId);
    }
}

module.exports = AuthService;
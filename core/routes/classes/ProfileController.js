const bcrypt = require('bcrypt');
const { generateSecret, verify, generateURI } = require('otplib');
const qrcode = require('qrcode');
const crypto = require('crypto');
const mailer = require('../../utils/Mailer');

class ProfileController {
    constructor(context) {
        this.context = context;
        this.db = context.db;
    }

    async getProfile(req, res) {
        try { res.json(await this.db.getUserProfile(req.session.userId)); } 
        catch (e) { res.status(500).json({ error: e.message }); }
    }

    async getSecurityStatus(req, res) {
        try {
            const user = await this.db.getUserByIdForAuth(req.session.userId);
            res.json({ is_totp_enabled: user && user.is_totp_enabled === 1 });
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    async updateProfile(req, res) {
        try {
            const currentUser = await this.db.getUserProfile(req.session.userId);
            const newEmail = req.body.email ? req.body.email.toLowerCase().trim() : '';
            
            let emailChanged = (newEmail !== '' && newEmail !== currentUser.email);
            let pendingEmailConfig = null;

            if (emailChanged) {
                const existingUser = await this.db.getUserByEmail(newEmail);
                if (existingUser && existingUser.id !== req.session.userId) {
                    return res.status(400).json({ error: "Cette adresse email est déjà utilisée par un autre compte." });
                }
                
                pendingEmailConfig = {
                    email: newEmail,
                    token: crypto.randomBytes(32).toString('hex'),
                    expires: Date.now() + 3600000
                };
            }

            await this.db.updateUserProfile(req.session.userId, req.body, pendingEmailConfig);

            if (emailChanged) {
                const protocol = req.secure || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
                const verificationLink = `${protocol}://${req.headers.host}/api/auth/verify-email?token=${pendingEmailConfig.token}`;
                await mailer.sendEmailVerification(newEmail, verificationLink);
                
                return res.json({ success: true, message: "Profil mis à jour ! Un email de validation a été envoyé à votre nouvelle adresse (valable 1 heure)." });
            }

            res.json({ success: true, message: "Profil mis à jour avec succès !" });
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    async updatePassword(req, res) {
        try {
            const user = await this.db.getUserByIdForAuth(req.session.userId);
            const match = await bcrypt.compare(req.body.currentPassword, user.password_hash);
            if (!match) return res.status(401).json({ error: "Mot de passe actuel incorrect." });
            
            const newHash = await bcrypt.hash(req.body.newPassword, 12);
            await this.db.updateUserPassword(req.session.userId, newHash);
            res.json({ success: true });
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    async generate2FA(req, res) {
        try {
            const user = await this.db.getUserByIdForAuth(req.session.userId);
            if (!user) throw new Error("Utilisateur introuvable.");

            const secret = generateSecret();
            await this.db.updateTOTP(req.session.userId, secret, 0);

            const otpauth = generateURI({ issuer: 'Focal', label: user.username, secret });
            const qrCodeImage = await qrcode.toDataURL(otpauth); 

            res.json({ secret, qrCodeImage });
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    async enable2FA(req, res) {
        try {
            const user = await this.db.getUserByIdForAuth(req.session.userId);
            if (!user || !user.totp_secret) return res.status(400).json({ error: "Aucun secret généré." });

            const result = await verify({ token: req.body.token, secret: user.totp_secret });
            
            if (result.valid) {
                await this.db.updateTOTP(req.session.userId, user.totp_secret, 1);
                res.json({ success: true });
            } else {
                res.status(400).json({ error: "Code invalide. Vérifiez l'heure de votre téléphone." });
            }
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    async disable2FA(req, res) {
        try {
            await this.db.updateTOTP(req.session.userId, null, 0);
            res.json({ success: true });
        } catch (e) { res.status(500).json({ error: e.message }); }
    }
}

module.exports = ProfileController;
const bcrypt = require('bcrypt');
const { generateSecret, verify, generateURI } = require('otplib');
const qrcode = require('qrcode');
const UserRepository = require('../../../core/auth/classes/UserRepository');

class SecurityController {
    constructor(context) {
        this.context = context;
        this.userRepo = new UserRepository(context.db);
    }

    async getSecurityStatus(req, res) {
        try {
            const user = await this.userRepo.getUserByIdForAuth(req.session.userId);
            res.json({ is_totp_enabled: user && user.is_totp_enabled === 1 });
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    async updatePassword(req, res) {
        try {
            const user = await this.userRepo.getUserByIdForAuth(req.session.userId);
            const match = await bcrypt.compare(req.body.currentPassword, user.password_hash);
            if (!match) return res.status(401).json({ error: "Mot de passe actuel incorrect." });
            if (typeof req.body.newPassword !== 'string' || req.body.newPassword.length === 0 || Buffer.byteLength(req.body.newPassword, 'utf8') > 72) {
                return res.status(400).json({ error: "Mot de passe invalide (1 à 72 octets requis)." });
            }
            const newHash = await bcrypt.hash(req.body.newPassword, 12);
            await this.userRepo.updateUserPassword(req.session.userId, newHash);
            res.json({ success: true });
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    async generate2FA(req, res) {
        try {
            const user = await this.userRepo.getUserByIdForAuth(req.session.userId);
            if (!user) throw new Error("Utilisateur introuvable.");

            const secret = generateSecret();
            await this.userRepo.updateTOTP(req.session.userId, secret, 0);
            const otpauth = generateURI({ issuer: 'Focal', label: user.username, secret });
            const qrCodeImage = await qrcode.toDataURL(otpauth);
            res.json({ secret, qrCodeImage });
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    async enable2FA(req, res) {
        try {
            const user = await this.userRepo.getUserByIdForAuth(req.session.userId);
            if (!user || !user.totp_secret) return res.status(400).json({ error: "Aucun secret généré." });
            const result = await verify({ token: req.body.token, secret: user.totp_secret });
            if (result.valid) {
                await this.userRepo.updateTOTP(req.session.userId, user.totp_secret, 1);
                res.json({ success: true });
            } else {
                res.status(400).json({ error: "Code invalide. Vérifiez l'heure de votre téléphone." });
            }
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    async disable2FA(req, res) {
        try {
            await this.userRepo.updateTOTP(req.session.userId, null, 0);
            res.json({ success: true });
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    async getWidgetKey(req, res) {
        try {
            const key = await this.userRepo.getOrGenerateWidgetKey(req.session.userId);
            res.json({ key });
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    async regenerateWidgetKey(req, res) {
        try {
            const newKey = await this.userRepo.regenerateWidgetKey(req.session.userId);
            if (this.context?.sockets && typeof this.context.sockets.disconnectWidgetSockets === 'function') {
                await this.context.sockets.disconnectWidgetSockets(req.session.userId);
            }
            res.json({ success: true, key: newKey });
        } catch (e) { res.status(500).json({ error: e.message }); }
    }
}

module.exports = SecurityController;
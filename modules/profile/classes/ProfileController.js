const crypto = require('crypto');
const mailer = require('../../../core/utils/Mailer');
const UserRepository = require('../../../core/auth/classes/UserRepository');

class ProfileController {
    constructor(context) {
        this.context = context;
        this.userRepo = new UserRepository(context.db);
    }

    async getProfile(req, res) {
        try {
            res.json(await this.userRepo.getUserProfile(req.session.userId));
        }
        catch (e) { res.status(500).json({ error: e.message }); }
    }

    async updateProfile(req, res) {
        try {
            const currentUser = await this.userRepo.getUserProfile(req.session.userId);
            const newEmail = req.body.email ? req.body.email.toLowerCase().trim() : '';
            let emailChanged = (newEmail !== '' && newEmail !== currentUser.email);
            let pendingEmailConfig = null;

            if (emailChanged) {
                const existingUser = await this.userRepo.getUserByEmail(newEmail);
                if (existingUser && existingUser.id !== req.session.userId) {
                    return res.status(400).json({ error: "Cette adresse email est déjà utilisée par un autre compte." });
                }
                pendingEmailConfig = {
                    email: newEmail,
                    token: crypto.randomBytes(32).toString('hex'),
                    expires: Date.now() + 3600000
                };
            }

            await this.userRepo.updateUserProfile(req.session.userId, req.body, pendingEmailConfig);
            if (emailChanged) {
                const protocol = req.secure || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
                const baseUrl = process.env.APP_BASE_URL
                    ? process.env.APP_BASE_URL.replace(/\/+$/, '')
                    : `${protocol}://${req.headers.host}`;
                const verificationLink = `${baseUrl}/api/auth/verify-email?token=${pendingEmailConfig.token}`;
                await mailer.sendEmailVerification(newEmail, verificationLink);
                return res.json({ success: true, message: "Profil mis à jour ! Un email de validation a été envoyé à votre nouvelle adresse (valable 1 heure)." });
            }

            res.json({ success: true, message: "Profil mis à jour avec succès !" });
        } catch (e) { res.status(500).json({ error: e.message }); }
    }
}

module.exports = ProfileController;
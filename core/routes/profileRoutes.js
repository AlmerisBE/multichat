const bcrypt = require('bcrypt');
const db = require('../database/DatabaseManager');
const { generateSecret, verify, generateURI } = require('otplib'); 
const qrcode = require('qrcode');
const crypto = require('crypto');
const mailer = require('../utils/Mailer');

module.exports = (router, context, isAuthenticated) => {
    // 1. Lire le profil
    router.get('/api/profile', isAuthenticated, async (req, res) => {
        try { res.json(await db.getUserProfile(req.session.userId)); } 
        catch (e) { res.status(500).json({ error: e.message }); }
    });

    // 1.bis. Lire le statut de sécurité (A2F)
    router.get('/api/profile/security', isAuthenticated, async (req, res) => {
        try {
            const user = await db.getUserByIdForAuth(req.session.userId);
            res.json({ is_totp_enabled: user && user.is_totp_enabled === 1 });
        } catch (e) { res.status(500).json({ error: e.message }); }
    });

    // 2. Mettre à jour les infos
    router.put('/api/profile', isAuthenticated, async (req, res) => {
        try {
            const currentUser = await db.getUserProfile(req.session.userId);
            const newEmail = req.body.email ? req.body.email.toLowerCase().trim() : '';
            
            let emailChanged = (newEmail !== '' && newEmail !== currentUser.email);
            let pendingEmailConfig = null;

            if (emailChanged) {
                const existingUser = await db.getUserByEmail(newEmail);
                if (existingUser && existingUser.id !== req.session.userId) {
                    return res.status(400).json({ error: "Cette adresse email est déjà utilisée par un autre compte." });
                }
                
                pendingEmailConfig = {
                    email: newEmail,
                    token: crypto.randomBytes(32).toString('hex'),
                    expires: Date.now() + 3600000 // Expire dans 1 heure
                };
            }

            await db.updateUserProfile(req.session.userId, req.body, pendingEmailConfig);

            if (emailChanged) {
                const protocol = req.secure || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
                const verificationLink = `${protocol}://${req.headers.host}/api/auth/verify-email?token=${pendingEmailConfig.token}`;
                await mailer.sendEmailVerification(newEmail, verificationLink);
                
                return res.json({ success: true, message: "Profil mis à jour ! Un email de validation a été envoyé à votre nouvelle adresse (valable 1 heure). Votre ancienne adresse reste active d'ici là." });
            }

            res.json({ success: true, message: "Profil mis à jour avec succès !" });
        } catch (e) { res.status(500).json({ error: e.message }); }
    });

    // 3. Mettre à jour le mot de passe
    router.put('/api/profile/password', isAuthenticated, async (req, res) => {
        try {
            const user = await db.getUserByIdForAuth(req.session.userId);
            const match = await bcrypt.compare(req.body.currentPassword, user.password_hash);
            if (!match) return res.status(401).json({ error: "Mot de passe actuel incorrect." });
            
            const newHash = await bcrypt.hash(req.body.newPassword, 12);
            await db.updateUserPassword(req.session.userId, newHash);
            res.json({ success: true });
        } catch (e) { res.status(500).json({ error: e.message }); }
    });

    // 4. Générer le secret et le QR Code pour l'A2F
    router.post('/api/profile/2fa/generate', isAuthenticated, async (req, res) => {
        try {
            const user = await db.getUserByIdForAuth(req.session.userId);
            if (!user) throw new Error("Utilisateur introuvable.");

            const secret = generateSecret();
            
            // On sauvegarde le secret, mais l'A2F n'est PAS ENCORE ACTIVÉ (is_totp_enabled = 0)
            await db.updateTOTP(req.session.userId, secret, 0);

            const otpauth = generateURI({
                issuer: 'Focal',
                label: user.username,
                secret: secret
            });
            const qrCodeImage = await qrcode.toDataURL(otpauth); 

            res.json({ secret, qrCodeImage });
        } catch (e) { res.status(500).json({ error: e.message }); }
    });

    // 5. Valider et activer définitivement l'A2F
    router.post('/api/profile/2fa/enable', isAuthenticated, async (req, res) => {
        try {
            const user = await db.getUserByIdForAuth(req.session.userId);
            if (!user || !user.totp_secret) return res.status(400).json({ error: "Aucun secret généré." });

            // ⚡ NOUVELLE API OTPLIB v13 (Asynchrone)
            const result = await verify({ token: req.body.token, secret: user.totp_secret });
            
            if (result.valid) {
                await db.updateTOTP(req.session.userId, user.totp_secret, 1);
                res.json({ success: true });
            } else {
                res.status(400).json({ error: "Code invalide. Vérifiez l'heure de votre téléphone." });
            }
        } catch (e) { res.status(500).json({ error: e.message }); }
    });

    // 6. Désactiver l'A2F (Procédure de retrait de clé active)
    router.delete('/api/profile/2fa', isAuthenticated, async (req, res) => {
        try {
            await db.updateTOTP(req.session.userId, null, 0);
            res.json({ success: true });
        } catch (e) { res.status(500).json({ error: e.message }); }
    });
};
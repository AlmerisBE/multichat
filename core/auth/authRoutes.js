const bcrypt = require('bcrypt');
const rateLimit = require('express-rate-limit');
const { authenticator } = require('otplib');
const db = require('../database/DatabaseManager');
const crypto = require('crypto');
const mailer = require('../utils/Mailer');

// 🛡️ Limitation à 5 créations de compte par heure par IP
const registerLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, 
    max: 5,
    message: { error: "Trop de requêtes. Veuillez réessayer plus tard." }
});

// 🛡️ Limitation à 10 tentatives de connexion par 15 minutes par IP
const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: { error: "Trop de tentatives de connexion. Compte temporairement bloqué." }
});

module.exports = (router, context, isAuthenticated) => {
    
    // --- INSCRIPTION (Enrichie avec envoi de mail d'activation) ---
    router.post('/api/auth/register', registerLimiter, async (req, res) => {
        if (req.body.website_url) return res.json({ success: true, message: "OK" });

        if (!req.body.email || !req.body.email.includes('@')) {
            return res.status(400).json({ error: "Une adresse email valide est requise." });
        }

        try { 
            const id = await db.createUser(req.body.username, req.body.email, await bcrypt.hash(req.body.password, 12));
            
            // ⚡ NOUVEAU : On ajoute une expiration d'une heure au jeton
            const verificationToken = crypto.randomBytes(32).toString('hex');
            const expiry = Date.now() + 3600000; // 1 heure
            await db.setVerificationToken(id, verificationToken, expiry);

            const protocol = req.secure || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
            const verificationLink = `${protocol}://${req.headers.host}/api/auth/verify-email?token=${verificationToken}`;
            
            await mailer.sendEmailVerification(req.body.email, verificationLink);
            
            res.json({ success: true, message: "Email de validation envoyé." }); 
        } 
        catch (e) { res.status(400).json({ error: "Ce nom d'utilisateur ou cet email est déjà pris." }); }
    });

    // --- COUPLAGE LIEN EMAIL : Validation du Jeton ---
    router.get('/api/auth/verify-email', async (req, res) => {
        try {
            const userId = await db.verifyUserEmail(req.query.token);
            if (userId) {
                // Redirection directe vers la page de connexion avec un drapeau de succès
                res.redirect('/login?verified=true');
            } else {
                res.status(400).send("Ce lien d'activation est invalide ou a déjà été utilisé.");
            }
        } catch (e) {
            res.status(500).send("Erreur interne lors de la validation : " + e.message);
        }
    });

    // --- CONNEXION ÉTAPE 1 (Vérification de l'état d'activation) ---
    router.post('/api/auth/login', loginLimiter, async (req, res) => {
        try {
            const user = await db.getUserByUsername(req.body.username);
            if (user && await bcrypt.compare(req.body.password, user.password_hash)) {
                
                // ⚡ BLOCAGE LOGICIEL : Interdiction si l'adresse email n'est pas validée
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
                    await context.platforms.initializeUserSession(user.id);
                    res.json({ success: true, requires2FA: false });
                });
                return;
            }
            res.status(401).json({ error: "Identifiants incorrects." });
        } catch (e) { res.status(500).json({ error: e.message }); }
    });

    // --- CONNEXION ÉTAPE 2 (Validation TOTP) ---
    router.post('/api/auth/login/2fa', loginLimiter, async (req, res) => {
        const pendingUserId = req.session.pending2FAUserId;
        if (!pendingUserId) return res.status(401).json({ error: "Session expirée. Veuillez vous reconnecter." });

        try {
            const user = await db.getUserById(pendingUserId);
            if (!user || !user.totp_secret) return res.status(400).json({ error: "Erreur de configuration A2F." });

            const isValid = authenticator.check(req.body.token, user.totp_secret);
            
            if (isValid) {
                // Succès : On valide définitivement la session
                req.session.userId = user.id;
                req.session.cookie.maxAge = req.session.rememberMe ? 30 * 24 * 60 * 60 * 1000 : null;
                
                // Nettoyage des variables temporaires
                delete req.session.pending2FAUserId;
                delete req.session.rememberMe;

                req.session.save(async () => {
                    await context.platforms.initializeUserSession(user.id);
                    res.json({ success: true });
                });
            } else {
                res.status(401).json({ error: "Code invalide." });
            }
        } catch (e) { res.status(500).json({ error: e.message }); }
    });

    // --- MOT DE PASSE OUBLIÉ (Demande) ---
    router.post('/api/auth/forgot-password', loginLimiter, async (req, res) => {
        try {
            const user = await db.getUserByEmail(req.body.email);
            // Toujours renvoyer un succès même si l'email n'existe pas (Sécurité Anti-Énumération)
            if (!user) return res.json({ success: true }); 

            // Génération d'un jeton aléatoire de 64 caractères
            const resetToken = crypto.randomBytes(32).toString('hex');
            const tokenExpiry = Date.now() + 3600000; // Valable 1 heure

            await db.setResetToken(user.id, resetToken, tokenExpiry);

            // Construction du lien de retour vers le front-end
            const protocol = req.secure || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
            const resetLink = `${protocol}://${req.headers.host}/login?reset_token=${resetToken}`;

            await mailer.sendPasswordReset(user.email, resetLink);
            res.json({ success: true });
        } catch (e) { res.status(500).json({ error: e.message }); }
    });

    // --- MOT DE PASSE OUBLIÉ (Validation) ---
    router.post('/api/auth/reset-password', loginLimiter, async (req, res) => {
        try {
            const user = await db.getUserByResetToken(req.body.token);
            if (!user) return res.status(400).json({ error: "Ce lien de réinitialisation est invalide ou a expiré." });

            const newHash = await bcrypt.hash(req.body.password, 12);
            await db.updateUserPassword(user.id, newHash);
            await db.clearResetToken(user.id);

            res.json({ success: true });
        } catch (e) { res.status(500).json({ error: e.message }); }
    });

    // --- RBAC : Obtenir les permissions de l'utilisateur actif ---
    router.get('/api/auth/permissions', isAuthenticated, async (req, res) => {
        try {
            const rbacData = await db.getUserPermissions(req.session.userId);
            res.json(rbacData);
        } catch (e) { res.status(500).json({ error: e.message }); }
    });

    router.post('/api/auth/logout', (req, res) => {
        req.session.destroy(() => { res.clearCookie('connect.sid'); res.json({ success: true }); });
    });
};
const rateLimit = require('express-rate-limit');
const AuthController = require('./classes/AuthController');

// 🛡️ Limiteurs inchangés
const registerLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, 
    max: 5,
    message: { error: "Trop de requêtes. Veuillez réessayer plus tard." }
});

const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: { error: "Trop de tentatives de connexion. Compte temporairement bloqué." }
});

module.exports = (router, context, isAuthenticated) => {
    // Instanciation du contrôleur avec le contexte global
    const authController = new AuthController(context);
    
    // Routage pur : On délègue le traitement au contrôleur
    router.post('/api/auth/register', registerLimiter, (req, res) => authController.register(req, res));
    router.get('/api/auth/verify-email', (req, res) => authController.verifyEmail(req, res));
    router.post('/api/auth/login', loginLimiter, (req, res) => authController.login(req, res));
    router.post('/api/auth/login/2fa', loginLimiter, (req, res) => authController.login2fa(req, res));
    router.post('/api/auth/forgot-password', loginLimiter, (req, res) => authController.forgotPassword(req, res));
    router.post('/api/auth/reset-password', loginLimiter, (req, res) => authController.resetPassword(req, res));
    router.get('/api/auth/permissions', isAuthenticated, (req, res) => authController.getPermissions(req, res));
    router.post('/api/auth/logout', (req, res) => authController.logout(req, res));
};
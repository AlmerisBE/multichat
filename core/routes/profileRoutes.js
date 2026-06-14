const ProfileController = require('./classes/ProfileController');

module.exports = (router, context, isAuthenticated) => {
    const controller = new ProfileController(context);

    router.get('/api/profile', isAuthenticated, (req, res) => controller.getProfile(req, res));
    router.get('/api/profile/security', isAuthenticated, (req, res) => controller.getSecurityStatus(req, res));
    router.put('/api/profile', isAuthenticated, (req, res) => controller.updateProfile(req, res));
    router.put('/api/profile/password', isAuthenticated, (req, res) => controller.updatePassword(req, res));
    router.post('/api/profile/2fa/generate', isAuthenticated, (req, res) => controller.generate2FA(req, res));
    router.post('/api/profile/2fa/enable', isAuthenticated, (req, res) => controller.enable2FA(req, res));
    router.delete('/api/profile/2fa', isAuthenticated, (req, res) => controller.disable2FA(req, res));
};
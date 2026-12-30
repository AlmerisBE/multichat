const PlatformController = require('../../modules/platforms/classes/PlatformController');

module.exports = (router, context, isAuthenticated) => {
    const controller = new PlatformController(context);

    router.get('/api/platforms/manifest', isAuthenticated, (req, res) => controller.getManifest(req, res));
    router.post('/api/onair/toggle', isAuthenticated, (req, res) => controller.toggleOnAir(req, res));
    router.post('/api/platforms/toggle', isAuthenticated, (req, res) => controller.togglePlatform(req, res));
    router.post('/api/platforms/youtube/quota-profile', isAuthenticated, (req, res) => controller.updateQuotaProfile(req, res));
    router.post('/api/platforms/youtube/rescan', isAuthenticated, (req, res) => controller.rescanYouTubeLive(req, res));
    router.get('/api/platforms/status/:platform', isAuthenticated, (req, res) => controller.getPlatformStatus(req, res));
    router.get('/api/platforms/auth-url/:platform', isAuthenticated, (req, res) => controller.getAuthUrl(req, res));
    router.delete('/api/platforms/:platform', isAuthenticated, (req, res) => controller.deletePlatform(req, res));
};
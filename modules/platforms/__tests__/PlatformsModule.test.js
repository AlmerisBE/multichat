const PlatformsModule = require('../PlatformsModule');
const fs = require('fs');

jest.mock('fs');
jest.mock('../classes/PlatformController', () => {
    return jest.fn().mockImplementation(() => ({
        getManifest: jest.fn(),
        toggleOnAir: jest.fn(),
        togglePlatform: jest.fn(),
        updateQuotaProfile: jest.fn(),
        rescanYouTubeLive: jest.fn(),
        getPlatformStatus: jest.fn(),
        getAuthUrl: jest.fn(),
        deletePlatform: jest.fn()
    }));
});

jest.mock('../../../core/utils/Logger', () => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn()
}));

describe('PlatformsModule', () => {
    let module;
    let router;
    const mockRequirePerm = jest.fn(() => (req, res, next) => next());

    beforeEach(() => {
        module = new PlatformsModule({});
        router = { use: jest.fn(), get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() };
        jest.clearAllMocks();
    });

    it('devrait retourner le manifeste', () => {
        expect(module.getManifest().id).toBe('platforms');
    });

    it('devrait enregistrer les routes', () => {
        module.registerRoutes(router, jest.fn(), mockRequirePerm);
        expect(router.use).toHaveBeenCalledWith('/assets/platforms', expect.any(Function));
        expect(router.get).toHaveBeenCalledWith('/platforms', expect.any(Function), expect.any(Function));
    });

    it('devrait servir la vue HTML avec injection de version', () => {
        fs.readFileSync.mockReturnValue('HTML ?v=APP_VERSION');
        module.registerRoutes(router, jest.fn(), mockRequirePerm);

        const handler = router.get.mock.calls.find(call => call[0] === '/platforms')[2];
        const res = { locals: { appVersion: 'v1' }, send: jest.fn() };

        handler({}, res);
        expect(res.send).toHaveBeenCalledWith('HTML ?v=v1');
    });

    it('devrait gérer l\'erreur de lecture HTML (500)', () => {
        const fs = require('fs');
        fs.readFileSync.mockImplementation(() => { throw new Error('Fichier introuvable'); });
        module.registerRoutes(router, jest.fn(), mockRequirePerm);

        const handler = router.get.mock.calls.find(call => call[0] === '/platforms')[2];
        const res = { status: jest.fn().mockReturnThis(), send: jest.fn() };

        handler({}, res);
        expect(res.status).toHaveBeenCalledWith(500);
        expect(res.send).toHaveBeenCalledWith("Erreur système de chargement de l'interface.");
    });

    it('devrait servir la vue HTML avec injection de Date.now() si appVersion est absent', () => {
        const mockDate = 123456789;
        jest.spyOn(Date, 'now').mockReturnValue(mockDate);
        fs.readFileSync.mockReturnValue('HTML ?v=APP_VERSION');

        module.registerRoutes(router, jest.fn(), mockRequirePerm);
        const handler = router.get.mock.calls.find(call => call[0] === '/platforms')[2];
        const res = { locals: {}, send: jest.fn() };

        handler({}, res);
        expect(res.send).toHaveBeenCalledWith(`HTML ?v=${mockDate}`);

        jest.restoreAllMocks();
    });

    it('devrait enregistrer les routes API', () => {
        const isAuthenticated = jest.fn();
        module.registerRoutes(router, isAuthenticated, mockRequirePerm);

        expect(router.get).toHaveBeenCalledWith('/api/platforms/manifest', isAuthenticated, expect.any(Function));
        expect(router.post).toHaveBeenCalledWith('/api/onair/toggle', isAuthenticated, expect.any(Function));
        expect(router.post).toHaveBeenCalledWith('/api/platforms/toggle', isAuthenticated, expect.any(Function));
        expect(router.post).toHaveBeenCalledWith('/api/platforms/youtube/quota-profile', isAuthenticated, expect.any(Function));
        expect(router.post).toHaveBeenCalledWith('/api/platforms/youtube/rescan', isAuthenticated, expect.any(Function));
        expect(router.get).toHaveBeenCalledWith('/api/platforms/status/:platform', isAuthenticated, expect.any(Function));
        expect(router.get).toHaveBeenCalledWith('/api/platforms/auth-url/:platform', isAuthenticated, expect.any(Function));
        expect(router.delete).toHaveBeenCalledWith('/api/platforms/:platform', isAuthenticated, expect.any(Function));
    });

    it('devrait appeler les méthodes du contrôleur pour les routes API', () => {
        module.registerRoutes(router, jest.fn(), mockRequirePerm);

        const PlatformController = require('../classes/PlatformController');
        const controllerInstance = PlatformController.mock.results[0].value;

        const getHandler = (method, path) => router[method].mock.calls.find(call => call[0] === path)[2];

        const req = {};
        const res = {};

        getHandler('get', '/api/platforms/manifest')(req, res);
        expect(controllerInstance.getManifest).toHaveBeenCalledWith(req, res);

        getHandler('post', '/api/onair/toggle')(req, res);
        expect(controllerInstance.toggleOnAir).toHaveBeenCalledWith(req, res);

        getHandler('post', '/api/platforms/toggle')(req, res);
        expect(controllerInstance.togglePlatform).toHaveBeenCalledWith(req, res);

        getHandler('post', '/api/platforms/youtube/quota-profile')(req, res);
        expect(controllerInstance.updateQuotaProfile).toHaveBeenCalledWith(req, res);

        getHandler('post', '/api/platforms/youtube/rescan')(req, res);
        expect(controllerInstance.rescanYouTubeLive).toHaveBeenCalledWith(req, res);

        getHandler('get', '/api/platforms/status/:platform')(req, res);
        expect(controllerInstance.getPlatformStatus).toHaveBeenCalledWith(req, res);

        getHandler('get', '/api/platforms/auth-url/:platform')(req, res);
        expect(controllerInstance.getAuthUrl).toHaveBeenCalledWith(req, res);

        getHandler('delete', '/api/platforms/:platform')(req, res);
        expect(controllerInstance.deletePlatform).toHaveBeenCalledWith(req, res);
    });
});
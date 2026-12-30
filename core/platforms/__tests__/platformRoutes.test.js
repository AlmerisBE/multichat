const platformRoutes = require('../platformRoutes');
const PlatformController = require('../../../modules/platforms/classes/PlatformController');

jest.mock('../../../modules/platforms/classes/PlatformController', () => {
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

describe('platformRoutes', () => {
    let router;
    let context;
    const mockIsAuthenticated = jest.fn((req, res, next) => next());

    beforeEach(() => {
        router = { get: jest.fn(), post: jest.fn(), delete: jest.fn() };
        context = {};
        jest.clearAllMocks();
    });

    it('devrait enregistrer les routes', () => {
        platformRoutes(router, context, mockIsAuthenticated);

        expect(router.get).toHaveBeenCalledWith('/api/platforms/manifest', mockIsAuthenticated, expect.any(Function));
        expect(router.post).toHaveBeenCalledWith('/api/onair/toggle', mockIsAuthenticated, expect.any(Function));
        expect(router.post).toHaveBeenCalledWith('/api/platforms/toggle', mockIsAuthenticated, expect.any(Function));
        expect(router.post).toHaveBeenCalledWith('/api/platforms/youtube/quota-profile', mockIsAuthenticated, expect.any(Function));
        expect(router.post).toHaveBeenCalledWith('/api/platforms/youtube/rescan', mockIsAuthenticated, expect.any(Function));
        expect(router.get).toHaveBeenCalledWith('/api/platforms/status/:platform', mockIsAuthenticated, expect.any(Function));
        expect(router.get).toHaveBeenCalledWith('/api/platforms/auth-url/:platform', mockIsAuthenticated, expect.any(Function));
        expect(router.delete).toHaveBeenCalledWith('/api/platforms/:platform', mockIsAuthenticated, expect.any(Function));
    });

    it('devrait appeler les méthodes du contrôleur pour les routes API', () => {
        platformRoutes(router, context, mockIsAuthenticated);
        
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

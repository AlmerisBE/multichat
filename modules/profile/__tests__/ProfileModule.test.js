const ProfileModule = require('../ProfileModule');
const fs = require('fs');

jest.mock('fs');
jest.mock('../classes/ProfileController', () => {
    return jest.fn().mockImplementation(() => ({
        getProfile: jest.fn(),
        updateProfile: jest.fn()
    }));
});

describe('ProfileModule', () => {
    let module;
    let router;
    const mockIsAuthenticated = jest.fn((req, res, next) => next());

    beforeEach(() => {
        module = new ProfileModule({});
        router = { use: jest.fn(), get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() };
        jest.clearAllMocks();
    });

    it('devrait retourner le manifeste', () => {
        const manifest = module.getManifest();
        expect(manifest.id).toBe('profile-info');
    });

    it('devrait enregistrer les routes', () => {
        module.registerRoutes(router, mockIsAuthenticated);
        
        expect(router.use).toHaveBeenCalledWith('/assets/profile', expect.any(Function));
        expect(router.get).toHaveBeenCalledWith('/profile', mockIsAuthenticated, expect.any(Function));
        expect(router.get).toHaveBeenCalledWith('/api/profile', mockIsAuthenticated, expect.any(Function));
        expect(router.put).toHaveBeenCalledWith('/api/profile', mockIsAuthenticated, expect.any(Function));
    });

    it('devrait servir la vue HTML avec injection de version', () => {
        fs.readFileSync.mockReturnValue('HTML ?v=APP_VERSION');
        module.registerRoutes(router, mockIsAuthenticated);
        
        const handler = router.get.mock.calls.find(call => call[0] === '/profile')[2];
        const res = { locals: { appVersion: 'v1' }, send: jest.fn() };
        
        handler({}, res);
        expect(res.send).toHaveBeenCalledWith('HTML ?v=v1');
    });

    it('devrait servir la vue HTML avec injection de Date.now() si appVersion est absent', () => {
        const mockDate = 123456789;
        jest.spyOn(Date, 'now').mockReturnValue(mockDate);
        fs.readFileSync.mockReturnValue('HTML ?v=APP_VERSION');
        
        module.registerRoutes(router, mockIsAuthenticated);
        const handler = router.get.mock.calls.find(call => call[0] === '/profile')[2];
        const res = { locals: {}, send: jest.fn() };
        
        handler({}, res);
        expect(res.send).toHaveBeenCalledWith(`HTML ?v=${mockDate}`);
        
        jest.restoreAllMocks();
    });

    it('devrait appeler les méthodes du contrôleur pour les routes API', () => {
        module.registerRoutes(router, mockIsAuthenticated);
        
        const ProfileController = require('../classes/ProfileController');
        const controllerInstance = ProfileController.mock.results[0].value;
        
        const getHandler = (method, path) => router[method].mock.calls.find(call => call[0] === path)[2];
        
        const req = {};
        const res = {};

        getHandler('get', '/api/profile')(req, res);
        expect(controllerInstance.getProfile).toHaveBeenCalledWith(req, res);

        getHandler('put', '/api/profile')(req, res);
        expect(controllerInstance.updateProfile).toHaveBeenCalledWith(req, res);
    });
});

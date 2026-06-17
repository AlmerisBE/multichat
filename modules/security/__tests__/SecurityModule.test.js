const SecurityModule = require('../SecurityModule');
const fs = require('fs');

jest.mock('fs');
jest.mock('../classes/SecurityController', () => {
    return jest.fn().mockImplementation(() => ({
        getSecurityStatus: jest.fn(),
        updatePassword: jest.fn(),
        generate2FA: jest.fn(),
        enable2FA: jest.fn(),
        disable2FA: jest.fn()
    }));
});

describe('SecurityModule', () => {
    let module;
    let router;
    const mockIsAuthenticated = jest.fn((req, res, next) => next());

    beforeEach(() => {
        module = new SecurityModule({});
        router = { use: jest.fn(), get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() };
        jest.clearAllMocks();
    });

    it('devrait retourner le manifeste', () => {
        const manifest = module.getManifest();
        expect(manifest.id).toBe('security');
    });

    it('devrait enregistrer les routes', () => {
        module.registerRoutes(router, mockIsAuthenticated);
        
        expect(router.use).toHaveBeenCalledWith('/assets/security', expect.any(Function));
        expect(router.get).toHaveBeenCalledWith('/security', mockIsAuthenticated, expect.any(Function));
        expect(router.get).toHaveBeenCalledWith('/api/profile/security', mockIsAuthenticated, expect.any(Function));
        expect(router.put).toHaveBeenCalledWith('/api/profile/password', mockIsAuthenticated, expect.any(Function));
        expect(router.post).toHaveBeenCalledWith('/api/profile/2fa/generate', mockIsAuthenticated, expect.any(Function));
        expect(router.post).toHaveBeenCalledWith('/api/profile/2fa/enable', mockIsAuthenticated, expect.any(Function));
        expect(router.delete).toHaveBeenCalledWith('/api/profile/2fa', mockIsAuthenticated, expect.any(Function));
    });

    it('devrait servir la vue HTML avec injection de version', () => {
        fs.readFileSync.mockReturnValue('HTML ?v=APP_VERSION');
        module.registerRoutes(router, mockIsAuthenticated);
        
        const handler = router.get.mock.calls.find(call => call[0] === '/security')[2];
        const res = { locals: { appVersion: 'v1' }, send: jest.fn() };
        
        handler({}, res);
        expect(res.send).toHaveBeenCalledWith('HTML ?v=v1');
    });

    it('devrait servir la vue HTML avec injection de Date.now() si appVersion est absent', () => {
        const mockDate = 123456789;
        jest.spyOn(Date, 'now').mockReturnValue(mockDate);
        fs.readFileSync.mockReturnValue('HTML ?v=APP_VERSION');
        
        module.registerRoutes(router, mockIsAuthenticated);
        const handler = router.get.mock.calls.find(call => call[0] === '/security')[2];
        const res = { locals: {}, send: jest.fn() };
        
        handler({}, res);
        expect(res.send).toHaveBeenCalledWith(`HTML ?v=${mockDate}`);
        
        jest.restoreAllMocks();
    });

    it('devrait appeler les méthodes du contrôleur pour les routes API', () => {
        module.registerRoutes(router, mockIsAuthenticated);
        
        const SecurityController = require('../classes/SecurityController');
        const controllerInstance = SecurityController.mock.results[0].value;
        
        const getHandler = (method, path) => router[method].mock.calls.find(call => call[0] === path)[2];
        
        const req = {};
        const res = {};

        getHandler('get', '/api/profile/security')(req, res);
        expect(controllerInstance.getSecurityStatus).toHaveBeenCalledWith(req, res);

        getHandler('put', '/api/profile/password')(req, res);
        expect(controllerInstance.updatePassword).toHaveBeenCalledWith(req, res);

        getHandler('post', '/api/profile/2fa/generate')(req, res);
        expect(controllerInstance.generate2FA).toHaveBeenCalledWith(req, res);

        getHandler('post', '/api/profile/2fa/enable')(req, res);
        expect(controllerInstance.enable2FA).toHaveBeenCalledWith(req, res);

        getHandler('delete', '/api/profile/2fa')(req, res);
        expect(controllerInstance.disable2FA).toHaveBeenCalledWith(req, res);
    });
});

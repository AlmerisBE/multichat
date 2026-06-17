const SuperadminModule = require('../SuperadminModule');
const fs = require('fs');

jest.mock('fs');
jest.mock('../classes/SuperAdminController', () => {
    return jest.fn().mockImplementation(() => ({
        getRoles: jest.fn(),
        updateRolePermissions: jest.fn()
    }));
});

describe('SuperadminModule', () => {
    let module;
    let router;
    const mockRequirePerm = jest.fn(() => (req, res, next) => next());
    const mockIsAuthenticated = jest.fn((req, res, next) => next());

    beforeEach(() => {
        module = new SuperadminModule({});
        router = { use: jest.fn(), get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() };
        jest.clearAllMocks();
    });

    it('devrait retourner le manifeste', () => {
        const manifest = module.getManifest();
        expect(manifest.id).toBe('superadmin');
    });

    it('devrait enregistrer les routes', () => {
        module.registerRoutes(router, mockIsAuthenticated, mockRequirePerm);
        
        expect(router.use).toHaveBeenCalledWith('/assets/superadmin', expect.any(Function));
        expect(router.get).toHaveBeenCalledWith('/superadmin', mockIsAuthenticated, expect.any(Function), expect.any(Function));
        expect(router.get).toHaveBeenCalledWith('/api/superadmin/roles', mockIsAuthenticated, expect.any(Function), expect.any(Function));
        expect(router.put).toHaveBeenCalledWith('/api/superadmin/roles/:id', mockIsAuthenticated, expect.any(Function), expect.any(Function));
    });

    it('devrait servir la vue HTML avec injection de version', () => {
        fs.readFileSync.mockReturnValue('HTML ?v=APP_VERSION');
        module.registerRoutes(router, mockIsAuthenticated, mockRequirePerm);
        
        const handler = router.get.mock.calls.find(call => call[0] === '/superadmin')[3];
        const res = { locals: { appVersion: 'v1' }, send: jest.fn() };
        
        handler({}, res);
        expect(res.send).toHaveBeenCalledWith('HTML ?v=v1');
    });

    it('devrait servir la vue HTML avec injection de Date.now() si appVersion est absent', () => {
        const mockDate = 123456789;
        jest.spyOn(Date, 'now').mockReturnValue(mockDate);
        fs.readFileSync.mockReturnValue('HTML ?v=APP_VERSION');
        
        module.registerRoutes(router, mockIsAuthenticated, mockRequirePerm);
        const handler = router.get.mock.calls.find(call => call[0] === '/superadmin')[3];
        const res = { locals: {}, send: jest.fn() };
        
        handler({}, res);
        expect(res.send).toHaveBeenCalledWith(`HTML ?v=${mockDate}`);
        
        jest.restoreAllMocks();
    });

    it('devrait appeler les méthodes du contrôleur pour les routes API', () => {
        module.registerRoutes(router, mockIsAuthenticated, mockRequirePerm);
        
        const SuperAdminController = require('../classes/SuperAdminController');
        const controllerInstance = SuperAdminController.mock.results[0].value;
        
        const getHandler = (method, path) => router[method].mock.calls.find(call => call[0] === path)[3];
        
        const req = {};
        const res = {};

        getHandler('get', '/api/superadmin/roles')(req, res);
        expect(controllerInstance.getRoles).toHaveBeenCalledWith(req, res);

        getHandler('put', '/api/superadmin/roles/:id')(req, res);
        expect(controllerInstance.updateRolePermissions).toHaveBeenCalledWith(req, res);
    });
});

const SessionsModule = require('../SessionsModule');
const fs = require('fs');

jest.mock('fs');
jest.mock('../classes/SessionsController', () => {
    return jest.fn().mockImplementation(() => ({
        deleteSession: jest.fn()
    }));
});

describe('SessionsModule', () => {
    let module;
    let router;
    const mockRequirePerm = jest.fn(() => (req, res, next) => next());
    const mockIsAuthenticated = jest.fn((req, res, next) => next());

    beforeEach(() => {
        module = new SessionsModule({});
        router = { use: jest.fn(), get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() };
        jest.clearAllMocks();
    });

    it('devrait retourner le manifeste', () => {
        const manifest = module.getManifest();
        expect(manifest.id).toBe('sessions_manager');
    });

    it('devrait enregistrer les routes', () => {
        module.registerRoutes(router, mockIsAuthenticated, mockRequirePerm);
        
        expect(router.use).toHaveBeenCalledWith('/assets/sessions', expect.any(Function));
        expect(router.get).toHaveBeenCalledWith('/sessions-manager', mockIsAuthenticated, expect.any(Function), expect.any(Function));
        expect(router.delete).toHaveBeenCalledWith('/api/analytics/sessions/:id', mockIsAuthenticated, expect.any(Function), expect.any(Function));
    });

    it('devrait servir la vue HTML avec injection de version', () => {
        fs.readFileSync.mockReturnValue('HTML ?v=APP_VERSION');
        module.registerRoutes(router, mockIsAuthenticated, mockRequirePerm);
        
        const handler = router.get.mock.calls.find(call => call[0] === '/sessions-manager')[3];
        const res = { locals: { appVersion: 'v1' }, send: jest.fn() };
        
        handler({}, res);
        expect(res.send).toHaveBeenCalledWith('HTML ?v=v1');
    });

    it('devrait servir la vue HTML avec injection de Date.now() si appVersion est absent', () => {
        const mockDate = 123456789;
        jest.spyOn(Date, 'now').mockReturnValue(mockDate);
        fs.readFileSync.mockReturnValue('HTML ?v=APP_VERSION');
        
        module.registerRoutes(router, mockIsAuthenticated, mockRequirePerm);
        const handler = router.get.mock.calls.find(call => call[0] === '/sessions-manager')[3];
        const res = { locals: {}, send: jest.fn() };
        
        handler({}, res);
        expect(res.send).toHaveBeenCalledWith(`HTML ?v=${mockDate}`);
        
        jest.restoreAllMocks();
    });

    it('devrait appeler les méthodes du contrôleur pour les routes API', () => {
        module.registerRoutes(router, mockIsAuthenticated, mockRequirePerm);
        
        const SessionsController = require('../classes/SessionsController');
        const controllerInstance = SessionsController.mock.results[0].value;
        
        const getHandler = (method, path) => router[method].mock.calls.find(call => call[0] === path)[3];
        
        const req = {};
        const res = {};

        getHandler('delete', '/api/analytics/sessions/:id')(req, res);
        expect(controllerInstance.deleteSession).toHaveBeenCalledWith(req, res);
    });
});

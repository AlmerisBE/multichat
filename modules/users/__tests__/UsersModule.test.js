const UsersModule = require('../UsersModule');
const fs = require('fs');

jest.mock('fs');
jest.mock('../classes/UsersController', () => {
    return jest.fn().mockImplementation(() => ({
        getUsers: jest.fn(),
        toggleUserBan: jest.fn()
    }));
});

jest.mock('../../../core/utils/Logger', () => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn()
}));

describe('UsersModule', () => {
    let module;
    let router;
    const mockRequirePerm = jest.fn(() => (req, res, next) => next());
    const mockIsAuthenticated = jest.fn((req, res, next) => next());

    beforeEach(() => {
        module = new UsersModule({});
        router = { use: jest.fn(), get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() };
        jest.clearAllMocks();
    });

    it('devrait retourner le manifeste', () => {
        const manifest = module.getManifest();
        expect(manifest.id).toBe('users');
    });

    it('devrait enregistrer les routes', () => {
        module.registerRoutes(router, mockIsAuthenticated, mockRequirePerm);

        expect(router.use).toHaveBeenCalledWith('/assets/users', expect.any(Function));
        expect(router.get).toHaveBeenCalledWith('/users', mockIsAuthenticated, expect.any(Function), expect.any(Function));
        expect(router.get).toHaveBeenCalledWith('/api/users', mockIsAuthenticated, expect.any(Function), expect.any(Function));
        expect(router.put).toHaveBeenCalledWith('/api/users/:id/ban', mockIsAuthenticated, expect.any(Function), expect.any(Function));
    });

    it('devrait servir la vue HTML avec injection de version', () => {
        fs.readFileSync.mockReturnValue('HTML ?v=APP_VERSION');
        module.registerRoutes(router, mockIsAuthenticated, mockRequirePerm);

        const handler = router.get.mock.calls.find(call => call[0] === '/users')[3];
        const res = { locals: { appVersion: 'v1' }, send: jest.fn() };

        handler({}, res);
        expect(res.send).toHaveBeenCalledWith('HTML ?v=v1');
    });

    it('devrait servir la vue HTML avec injection de Date.now() si appVersion est absent', () => {
        const mockDate = 123456789;
        jest.spyOn(Date, 'now').mockReturnValue(mockDate);
        fs.readFileSync.mockReturnValue('HTML ?v=APP_VERSION');

        module.registerRoutes(router, mockIsAuthenticated, mockRequirePerm);
        const handler = router.get.mock.calls.find(call => call[0] === '/users')[3];
        const res = { locals: {}, send: jest.fn() };

        handler({}, res);
        expect(res.send).toHaveBeenCalledWith(`HTML ?v=${mockDate}`);

        jest.restoreAllMocks();
    });

    it('devrait gérer l\'erreur de lecture HTML (500)', () => {
        fs.readFileSync.mockImplementation(() => { throw new Error('Fichier introuvable'); });
        module.registerRoutes(router, mockIsAuthenticated, mockRequirePerm);

        const handler = router.get.mock.calls.find(call => call[0] === '/users')[3];
        const res = { status: jest.fn().mockReturnThis(), send: jest.fn() };

        handler({}, res);
        expect(res.status).toHaveBeenCalledWith(500);
        expect(res.send).toHaveBeenCalledWith("Erreur système de chargement de l'interface.");
    });

    it('devrait appeler les méthodes du contrôleur pour les routes API', () => {
        module.registerRoutes(router, mockIsAuthenticated, mockRequirePerm);

        const UsersController = require('../classes/UsersController');
        const controllerInstance = UsersController.mock.results[0].value;

        const getHandler = (method, path) => router[method].mock.calls.find(call => call[0] === path)[3];

        const req = {};
        const res = {};

        getHandler('get', '/api/users')(req, res);
        expect(controllerInstance.getUsers).toHaveBeenCalledWith(req, res);

        getHandler('put', '/api/users/:id/ban')(req, res);
        expect(controllerInstance.toggleUserBan).toHaveBeenCalledWith(req, res);
    });
});

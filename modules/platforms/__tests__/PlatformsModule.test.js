const PlatformsModule = require('../PlatformsModule');
const fs = require('fs');

jest.mock('fs');
// On mocke le contrôleur pour ne tester que le routeur
jest.mock('../classes/PlatformController', () => jest.fn().mockImplementation(() => ({})));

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
        
        // On isole la fonction de callback attachée à la route /platforms
        const handler = router.get.mock.calls.find(call => call[0] === '/platforms')[2];
        const res = { locals: { appVersion: 'v1' }, send: jest.fn() };
        
        handler({}, res);
        expect(res.send).toHaveBeenCalledWith('HTML ?v=v1');
    });

    it('devrait gérer l\'erreur de lecture HTML (500)', () => {
        fs.readFileSync.mockImplementation(() => { throw new Error('Fichier introuvable'); });
        module.registerRoutes(router, jest.fn(), mockRequirePerm);
        
        const handler = router.get.mock.calls.find(call => call[0] === '/platforms')[2];
        const res = { status: jest.fn().mockReturnThis(), send: jest.fn() };
        
        expect(() => handler({}, res)).toThrow('Fichier introuvable');
    });
});
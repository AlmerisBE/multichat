const PluginManager = require('../PluginManager');

// Mock du Logger
jest.mock('../../utils/Logger', () => ({
    info: jest.fn(), error: jest.fn()
}));

// ⚡ CORRECTION : Ajout d'un '../' pour remonter à la racine depuis le sous-dossier __tests__
jest.mock('../../../plugins/fake/FakePlugin', () => {
    return class FakePlugin {
        constructor() {
            this.registerRoutes = jest.fn();
            this.registerSocket = jest.fn();
            this.onUserActive = jest.fn();
            this.onUserInactive = jest.fn();
        }
    };
}, { virtual: true });

describe('PluginManager', () => {
    let pluginManager;
    let mockContext;
    let mockConfigPlugins;

    beforeEach(() => {
        mockContext = { db: {} };
        mockConfigPlugins = { Fake: true, InactivePlugin: false };

        pluginManager = new PluginManager(mockContext, mockConfigPlugins);
    });

    describe('Initialisation', () => {
        it('devrait instancier uniquement les plugins activés dans la config', () => {
            expect(pluginManager.plugins.length).toBe(1);
            expect(pluginManager.plugins[0].constructor.name).toBe('FakePlugin');
        });
    });

    describe('Délégation aux plugins enfants', () => {
        let fakeInstance;

        beforeEach(() => {
            fakeInstance = pluginManager.plugins[0];
        });

        it('registerRoutes() devrait cascader vers tous les plugins', () => {
            const mockRouter = {};
            const mockIsAuth = jest.fn();
            const mockRequirePerm = jest.fn();
            
            pluginManager.registerRoutes(mockRouter, mockIsAuth, mockRequirePerm);
            expect(fakeInstance.registerRoutes).toHaveBeenCalledWith(mockRouter, mockIsAuth, mockRequirePerm);
        });

        it('registerSocket() devrait cascader vers tous les plugins', () => {
            const mockSocket = {};
            pluginManager.registerSocket(mockSocket, 42);
            expect(fakeInstance.registerSocket).toHaveBeenCalledWith(mockSocket, 42);
        });

        it('onUserActive() et onUserInactive() devraient cascader proprement', () => {
            pluginManager.onUserActive(10);
            expect(fakeInstance.onUserActive).toHaveBeenCalledWith(10);

            pluginManager.onUserInactive(10);
            expect(fakeInstance.onUserInactive).toHaveBeenCalledWith(10);
        });
    });
});
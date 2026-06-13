const PluginManager = require('../PluginManager');
const BasePlugin = require('../BasePlugin');

// Mock du Logger
jest.mock('../../utils/Logger', () => ({
    info: jest.fn(), error: jest.fn()
}));

// Création d'un faux plugin pour tester le routage
class FakePlugin extends BasePlugin {
    registerRoutes = jest.fn();
    registerSocket = jest.fn();
    onUserActive = jest.fn();
    onUserInactive = jest.fn();
}

describe('PluginManager', () => {
    let pluginManager;
    let mockContext;
    let mockConfigPlugins;

    beforeEach(() => {
        mockContext = { db: {} };
        mockConfigPlugins = { Fake: true, InactivePlugin: false };

        // On trompe require() pour fournir notre Faux Plugin
        jest.mock('../../plugins/fake/FakePlugin', () => FakePlugin, { virtual: true });

        pluginManager = new PluginManager(mockContext, mockConfigPlugins);
    });

    describe('Initialisation', () => {
        it('devrait instancier uniquement les plugins activés dans la config', () => {
            expect(pluginManager.plugins.length).toBe(1);
            expect(pluginManager.plugins[0]).toBeInstanceOf(FakePlugin);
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
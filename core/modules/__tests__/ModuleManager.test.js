const ModuleManager = require('../ModuleManager');
const fs = require('fs');
const path = require('path');
const Logger = require('../../utils/Logger');

jest.mock('fs');
jest.mock('../../utils/Logger', () => ({
    info: jest.fn(),
    error: jest.fn()
}));

class MockModule {
    constructor(context) { this.context = context; }
    registerRoutes = jest.fn();
    registerSocket = jest.fn();
    onUserActive = jest.fn();
    onUserInactive = jest.fn();
}

jest.mock('virtual-mock-module', () => MockModule, { virtual: true });
jest.mock('virtual-broken-module', () => { throw new Error('Broken'); }, { virtual: true });

describe('ModuleManager', () => {
    let context;
    let originalJoin;

    beforeAll(() => {
        originalJoin = path.join;
    });

    afterAll(() => {
        path.join = originalJoin;
    });

    beforeEach(() => {
        context = {};
        jest.clearAllMocks();
        path.join = jest.fn((...args) => {
            const result = originalJoin(...args);
            if (result.endsWith('MockModule.js')) return 'virtual-mock-module';
            if (result.endsWith('BrokenModule.js')) return 'virtual-broken-module';
            return result;
        });
    });

    it('devrait instancier et charger les modules si le dossier existe', () => {
        fs.existsSync.mockImplementation((p) => {
            if (p && p.includes && p.includes('modules')) return true; 
            if (p === 'virtual-mock-module') return true; 
            return false;
        });

        fs.readdirSync.mockReturnValue(['mock']);
        fs.statSync.mockReturnValue({ isDirectory: () => true });

        const manager = new ModuleManager(context);
        expect(manager.modules.length).toBe(1);
        expect(manager.modules[0]).toBeInstanceOf(MockModule);
        expect(Logger.info).toHaveBeenCalledWith(expect.stringContaining('Module chargé : MockModule'));
    });

    it('ne devrait rien charger si le dossier modules n\'existe pas', () => {
        fs.existsSync.mockReturnValue(false);
        const manager = new ModuleManager(context);
        expect(manager.modules.length).toBe(0);
    });

    it('devrait gérer les erreurs de chargement de module', () => {
        fs.existsSync.mockImplementation((p) => {
            if (p && p.includes && p.includes('modules')) return true; 
            if (p === 'virtual-broken-module') return true; 
            return false;
        });
        fs.readdirSync.mockReturnValue(['broken']);
        fs.statSync.mockReturnValue({ isDirectory: () => true });

        const manager = new ModuleManager(context);
        expect(manager.modules.length).toBe(0);
        expect(Logger.error).toHaveBeenCalledWith(expect.stringContaining('Échec chargement du module broken'), 'Broken');
    });

    it('devrait déléguer registerRoutes, registerSocket, onUserActive et onUserInactive', () => {
        fs.existsSync.mockReturnValue(false); 
        const manager = new ModuleManager(context);
        
        const mockMod = new MockModule(context);
        manager.modules.push(mockMod);

        const router = {};
        manager.registerRoutes(router, true, false);
        expect(mockMod.registerRoutes).toHaveBeenCalledWith(router, true, false);

        manager.registerSocket('socket', 1);
        expect(mockMod.registerSocket).toHaveBeenCalledWith('socket', 1);

        manager.onUserActive(1);
        expect(mockMod.onUserActive).toHaveBeenCalledWith(1);

        manager.onUserInactive(1);
        expect(mockMod.onUserInactive).toHaveBeenCalledWith(1);
    });
});

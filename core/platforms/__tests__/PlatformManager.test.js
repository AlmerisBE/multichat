const PlatformManager = require('../PlatformManager');
const EventEmitter = require('events');

jest.mock('../../utils/Logger', () => ({
    info: jest.fn(),
    error: jest.fn()
}));

class MockPlatform extends EventEmitter {
    constructor(config, context, userId) {
        super();
        this.config = config;
        this.context = context;
        this.userId = userId;
        this.router = { use: jest.fn() };
    }
    async init() { return true; }
    async loadUserCredentials() { return true; }
    connect() {}
    async getMetrics() { return { viewers: 10 }; }
    destroy() {}
}

jest.mock('../../../platforms/mock_platform', () => MockPlatform, { virtual: true });
jest.mock('../../../platforms/broken_platform', () => {
    throw new Error('Broken platform');
}, { virtual: true });

describe('PlatformManager', () => {
    let manager;
    let context;
    let config;

    beforeEach(() => {
        context = { 
          eventBus: { clearUser: jest.fn(), on: jest.fn(), off: jest.fn() } 
        };
        config = {
            platforms: {
                mock_platform: { enabled: true },
                broken_platform: { enabled: true },
                disabled_platform: { enabled: false }
            }
        };
        manager = new PlatformManager(config, context);
        manager.dispatcher = {
            handleForceDisconnect: jest.fn(),
            handleOAuthSuccess: jest.fn()
        };
        jest.clearAllMocks();
    });

    it('devrait charger les modules maîtres', async () => {
        const router = { use: jest.fn() };
        await manager.loadModules(router);
        
        expect(manager.masterInstances.has('mock_platform')).toBe(true);
        expect(manager.masterInstances.has('broken_platform')).toBe(false);
        expect(manager.masterInstances.has('disabled_platform')).toBe(false);

        expect(router.use).toHaveBeenCalledWith('/auth/mock_platform', expect.anything());

        const masterInstance = manager.masterInstances.get('mock_platform');
        masterInstance.emit('oauth_force_disconnect', 1);
        expect(manager.dispatcher.handleForceDisconnect).toHaveBeenCalledWith('mock_platform', 1);

        await masterInstance.emit('oauth_success', 1);
        expect(manager.dispatcher.handleOAuthSuccess).toHaveBeenCalledWith('mock_platform', 1);
    });

    it('devrait initialiser une session utilisateur', async () => {
        const result = await manager.initializeUserSession(1);
        expect(result).toBe(true);
        
        const userMap = manager.userPlatforms.get(1);
        expect(userMap).toBeDefined();
        expect(userMap.has('mock_platform')).toBe(true);
        expect(userMap.has('broken_platform')).toBe(false);

        jest.spyOn(userMap, 'set');
        const result2 = await manager.initializeUserSession(1);
        expect(result2).toBe(true);
        expect(userMap.set).not.toHaveBeenCalled(); 
    });

    it('devrait retourner les métriques de toutes les plateformes de l\'utilisateur', async () => {
        await manager.initializeUserSession(1);
        const metrics = await manager.getMetrics(1);
        
        expect(metrics).toEqual({ mock_platform: { viewers: 10 } });
        
        const noMetrics = await manager.getMetrics(2);
        expect(noMetrics).toEqual({});
    });

    it('devrait retourner une instance de plateforme spécifique', async () => {
        await manager.initializeUserSession(1);
        const instance = manager.getPlatformInstance(1, 'mock_platform');
        expect(instance).toBeDefined();
        
        const noInstance = manager.getPlatformInstance(1, 'invalid');
        expect(noInstance).toBeUndefined();
    });

    it('devrait détruire la session utilisateur', async () => {
        await manager.initializeUserSession(1);
        const instance = manager.getPlatformInstance(1, 'mock_platform');
        jest.spyOn(instance, 'destroy');

        manager.destroyUserSession(1);
        
        expect(instance.destroy).toHaveBeenCalled();
        expect(manager.userPlatforms.has(1)).toBe(false);
        
        expect(() => manager.destroyUserSession(2)).not.toThrow();
    });

    it('devrait dédupliquer les appels concurrents à initializeUserSession et supporter connectLive: false', async () => {
        const connectSpy = jest.spyOn(MockPlatform.prototype, 'connect');
        const initSpy = jest.spyOn(MockPlatform.prototype, 'init');

        // 1. Deux appels concurrents en mode passif (ex: double widget Régie OBS au boot)
        const [r1, r2] = await Promise.all([
            manager.initializeUserSession(77, { connectLive: false }),
            manager.initializeUserSession(77, { connectLive: false })
        ]);

        expect(r1).toBe(true);
        expect(r2).toBe(true);
        expect(initSpy).toHaveBeenCalledTimes(1);
        expect(connectSpy).not.toHaveBeenCalled();

        // 2. Promotion en écoute temps réel lorsqu'un WebSocket actif se connecte
        await manager.initializeUserSession(77, { connectLive: true });
        expect(connectSpy).toHaveBeenCalledTimes(1);

        manager.destroyUserSession(77);
    });
});
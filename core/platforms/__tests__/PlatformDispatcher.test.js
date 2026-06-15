const PlatformDispatcher = require('../classes/PlatformDispatcher');

describe('PlatformDispatcher - Routage des événements OAuth', () => {
    let dispatcher;
    let mockManager;
    let mockPlatformInstance;

    beforeEach(() => {
        mockPlatformInstance = {
            destroy: jest.fn(),
            loadUserCredentials: jest.fn().mockResolvedValue(true),
            disconnect: jest.fn(),
            connect: jest.fn()
        };

        mockManager = {
            userPlatforms: new Map([
                [42, new Map([['twitch', mockPlatformInstance]])]
            ]),
            initializeUserSession: jest.fn()
        };

        dispatcher = new PlatformDispatcher(mockManager);
    });

    it('devrait détruire et purger l\'instance lors d\'une déconnexion forcée', () => {
        dispatcher.handleForceDisconnect('twitch', 42);

        expect(mockPlatformInstance.destroy).toHaveBeenCalledTimes(1);
        expect(mockManager.userPlatforms.get(42).has('twitch')).toBe(false);
    });

    it('devrait recharger les jetons et redémarrer la plateforme lors d\'un succès OAuth', async () => {
        await dispatcher.handleOAuthSuccess('twitch', 42);

        expect(mockPlatformInstance.loadUserCredentials).toHaveBeenCalledWith(42);
        expect(mockPlatformInstance.disconnect).toHaveBeenCalledTimes(1);
        expect(mockPlatformInstance.connect).toHaveBeenCalledTimes(1);
        expect(mockManager.initializeUserSession).not.toHaveBeenCalled();
    });

    it('devrait initialiser une nouvelle session si la plateforme n\'était pas active en RAM', async () => {
        // Utilisateur sans instance Twitch active en mémoire
        await dispatcher.handleOAuthSuccess('twitch', 99);

        expect(mockManager.initializeUserSession).toHaveBeenCalledWith(99);
    });
});
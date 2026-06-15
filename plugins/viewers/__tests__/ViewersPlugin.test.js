const ViewersPlugin = require('../ViewersPlugin');
const EventBus = require('../../../core/events/EventBus');

describe('ViewersPlugin - Suivi des spectateurs actifs', () => {
    let plugin;
    let mockContext;

    beforeEach(() => {
        jest.useFakeTimers();
        
        mockContext = {
            eventBus: new EventBus(),
            sockets: { broadcastMemberList: jest.fn() }
        };

        plugin = new ViewersPlugin(mockContext);
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it('devrait créer une nouvelle entrée utilisateur si elle n\'existe pas', () => {
        const map = plugin.dispatcher._getViewerMap(42); // ⚡ Cible le dispatcher
        expect(map).toBeInstanceOf(Map);
        expect(plugin.activeViewersDB.has(42)).toBe(true);
    });

    it('devrait nettoyer la base de données quand l\'utilisateur ferme sa session (Inactive)', () => {
        plugin.dispatcher._getViewerMap(10); // ⚡ Cible le dispatcher
        plugin.onUserInactive(10); 
        
        expect(plugin.activeViewersDB.has(10)).toBe(false);
    });

    describe('Logique de mise à jour et d\'expiration (5 minutes)', () => {
        it('devrait ajouter un viewer et l\'envoyer au client', () => {
            const userId = 1;
            
            plugin.getDispatchers().members(userId, { platform: 'twitch', members: ['Alice', 'Bob'] });

            const map = plugin.dispatcher._getViewerMap(userId); // ⚡ Cible le dispatcher
            expect(map.size).toBe(2);
            expect(map.get('twitch-alice')).toMatchObject({ name: 'Alice', platform: 'twitch' });
            
            expect(mockContext.sockets.broadcastMemberList).toHaveBeenCalledWith(userId, expect.objectContaining({ count: 2 }));
        });

        it('devrait ignorer un viewer s\'il est inactif depuis plus de 5 minutes', () => {
            const userId = 2;
            
            plugin.getDispatchers().members(userId, { platform: 'youtube', members: ['Alice'] });
            jest.advanceTimersByTime(6 * 60 * 1000);
            plugin.getDispatchers().members(userId, { platform: 'youtube', members: ['Bob'] });

            expect(mockContext.sockets.broadcastMemberList).toHaveBeenLastCalledWith(userId, expect.objectContaining({ 
                count: 1, 
                viewers: expect.arrayContaining([
                    expect.objectContaining({ name: 'Bob' })
                ])
            }));
            
            expect(plugin.dispatcher._getViewerMap(userId).has('youtube-alice')).toBe(true); // ⚡ Cible le dispatcher
        });

        it('devrait mettre à jour le statut du viewer s\'il parle dans le chat', () => {
            const userId = 3;
            
            mockContext.eventBus.emit('chatMessage', { userId, msg: { author: 'Alice', platform: 'twitch' } });
            
            const map = plugin.dispatcher._getViewerMap(userId); // ⚡ Cible le dispatcher
            expect(map.has('twitch-alice')).toBe(true);
        });
    });

    it('devrait retourner le manifeste du plugin', () => {
        expect(plugin.getManifest().id).toBe('viewers');
    });

    it('devrait enregistrer les routes', () => {
        const mockRouter = { use: jest.fn(), get: jest.fn() };
        plugin.registerRoutes(mockRouter, jest.fn(), jest.fn());
        expect(mockRouter.use).toHaveBeenCalled();
    });
});
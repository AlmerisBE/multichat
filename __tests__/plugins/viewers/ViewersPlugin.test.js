const ViewersPlugin = require('../../../plugins/viewers/ViewersPlugin');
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
        const map = plugin._getViewerMap(42);
        expect(map).toBeInstanceOf(Map);
        expect(plugin.activeViewersDB.has(42)).toBe(true);
    });

    it('devrait nettoyer la base de données quand l\'utilisateur ferme sa session (Inactive)', () => {
        plugin._getViewerMap(10); // Crée la map
        plugin.onUserInactive(10); // L'utilisateur part
        
        expect(plugin.activeViewersDB.has(10)).toBe(false);
    });

    describe('Logique de mise à jour et d\'expiration (5 minutes)', () => {
        it('devrait ajouter un viewer et l\'envoyer au client', () => {
            const userId = 1;
            
            plugin.getDispatchers().members(userId, { platform: 'twitch', members: ['Alice', 'Bob'] });

            const map = plugin._getViewerMap(userId);
            expect(map.size).toBe(2);
            expect(map.get('twitch-alice')).toMatchObject({ name: 'Alice', platform: 'twitch' });
            
            // Vérifie que le socket broadcast reçoit la bonne taille
            expect(mockContext.sockets.broadcastMemberList).toHaveBeenCalledWith(userId, expect.objectContaining({ count: 2 }));
        });

        it('devrait ignorer un viewer s\'il est inactif depuis plus de 5 minutes', () => {
            const userId = 2;
            
            // 1. On signale qu'Alice est présente
            plugin.getDispatchers().members(userId, { platform: 'youtube', members: ['Alice'] });
            
            // 2. On avance le temps de 6 minutes
            jest.advanceTimersByTime(6 * 60 * 1000);
            
            // 3. Bob arrive (Alice ne fait rien)
            plugin.getDispatchers().members(userId, { platform: 'youtube', members: ['Bob'] });

            // 4. L'outil doit diffuser une liste contenant UNIQUEMENT Bob, car Alice a expiré
            expect(mockContext.sockets.broadcastMemberList).toHaveBeenLastCalledWith(userId, expect.objectContaining({ 
                count: 1, 
                viewers: expect.arrayContaining([
                    expect.objectContaining({ name: 'Bob' })
                ])
            }));
            
            // Alice est toujours en base, mais filtrée à l'affichage
            expect(plugin._getViewerMap(userId).has('youtube-alice')).toBe(true);
        });

        it('devrait mettre à jour le statut du viewer s\'il parle dans le chat', () => {
            const userId = 3;
            
            // Alice parle sur le chat
            mockContext.eventBus.emit('chatMessage', { userId, msg: { author: 'Alice', platform: 'twitch' } });
            
            const map = plugin._getViewerMap(userId);
            expect(map.has('twitch-alice')).toBe(true);
        });
    });
});
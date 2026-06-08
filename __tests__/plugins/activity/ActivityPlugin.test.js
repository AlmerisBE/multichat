const ActivityPlugin = require('../../../plugins/activity/ActivityPlugin');
const EventBus = require('../../../core/events/EventBus');

describe('ActivityPlugin - Historique et Détection du Direct', () => {
    let plugin;
    let mockContext;
    let mockSocket;

    beforeEach(() => {
        mockContext = {
            eventBus: new EventBus(),
            db: { 
                logStreamEvent: jest.fn().mockResolvedValue(true),
                getRecentEvents: jest.fn().mockResolvedValue([{ type: 'sub' }])
            },
            sockets: { broadcastEvent: jest.fn() },
            onAirManager: { toggleState: jest.fn() }
        };

        mockSocket = { emit: jest.fn() };
        plugin = new ActivityPlugin(mockContext);
    });

    it('devrait envoyer l\'historique d\'activité lors de la connexion d\'un client', async () => {
        await plugin.registerSocket(mockSocket, 42);
        
        // Le flush des promesses est nécessaire car la méthode utilise .then()
        await new Promise(process.nextTick); 
        
        expect(mockContext.db.getRecentEvents).toHaveBeenCalledWith(42, 50);
        expect(mockSocket.emit).toHaveBeenCalledWith('activity-history', [{ type: 'sub' }]);
    });

    describe('Traitement des Événements (EventBus & Dispatcher)', () => {
        it('devrait logguer l\'événement classique et le diffuser', async () => {
            const ev = { platform: 'twitch', type: 'sub', username: 'Bob' };
            await plugin.getDispatchers().event(1, ev);

            expect(mockContext.db.logStreamEvent).toHaveBeenCalledWith(1, ev);
            expect(mockContext.sockets.broadcastEvent).toHaveBeenCalledWith(1, ev);
            expect(mockContext.onAirManager.toggleState).not.toHaveBeenCalled();
        });

        it('devrait allumer la régie (On Air) si le flux signale "live_online"', async () => {
            const ev = { platform: 'youtube', type: 'live_online' };
            
            // On passe par l'EventBus pour tester la mécanique d'écoute
            mockContext.eventBus.emit('streamEvent', { userId: 2, event: ev });
            await new Promise(process.nextTick); 

            expect(mockContext.onAirManager.toggleState).toHaveBeenCalledWith(2, true);
        });

        it('devrait éteindre la régie si le flux signale "live_offline"', async () => {
            const ev = { platform: 'twitch', type: 'live_offline' };
            
            await plugin.getDispatchers().event(3, ev);

            expect(mockContext.onAirManager.toggleState).toHaveBeenCalledWith(3, false);
        });
    });
});
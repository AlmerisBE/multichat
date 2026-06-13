const AnalyticsPlugin = require('../AnalyticsPlugin');
const EventBus = require('../../../core/events/EventBus');

// Mock du Logger
jest.mock('../../../core/utils/Logger', () => ({
    info: jest.fn(), warn: jest.fn(), error: jest.fn()
}));

describe('AnalyticsPlugin - Moteur de Collecte de Données', () => {
    let plugin;
    let mockContext;

    beforeEach(() => {
        jest.useFakeTimers();

        mockContext = {
            eventBus: new EventBus(),
            db: {
                startStreamSession: jest.fn().mockResolvedValue(99),
                endStreamSession: jest.fn().mockResolvedValue(),
                logStreamMetric: jest.fn().mockResolvedValue()
            },
            platforms: {
                getMetrics: jest.fn().mockResolvedValue({ 
                    twitch: { viewers: 150, gameName: 'Elden Ring' },
                    youtube: { viewers: 50, gameName: null }
                })
            },
            sockets: {
                io: {
                    to: jest.fn().mockReturnThis(),
                    emit: jest.fn()
                }
            }
        };

        plugin = new AnalyticsPlugin(mockContext);
    });

    afterEach(() => {
        jest.clearAllTimers();
        jest.useRealTimers();
    });

    describe('Cycle de vie des sessions', () => {
        it('devrait démarrer une session lors du signal OnAir', async () => {
            mockContext.eventBus.emit('onAirStatusChanged', { userId: 42, online: true });
            
            // ⚡ CORRECTION : Flush sécurisé compatible avec jest.useFakeTimers()
            await Promise.resolve();
            await Promise.resolve();

            expect(mockContext.db.startStreamSession).toHaveBeenCalledWith(42);
            expect(plugin.sessions.has(42)).toBe(true);
            expect(plugin.sessions.get(42).sessionId).toBe(99);
        });

        it('devrait clôturer la session lors du signal OffAir', async () => {
            // Création forcée d'une session
            plugin.sessions.set(42, { sessionId: 99, intervalId: 123 });
            
            mockContext.eventBus.emit('onAirStatusChanged', { userId: 42, online: false });
            
            // ⚡ CORRECTION : Flush sécurisé
            await Promise.resolve();
            await Promise.resolve();

            expect(mockContext.db.endStreamSession).toHaveBeenCalledWith(99);
            expect(plugin.sessions.has(42)).toBe(false);
        });
    });

    describe('Agrégation des événements de Chat et Médias', () => {
        it('devrait accumuler les messages et chatteurs uniques', () => {
            plugin.sessions.set(10, { messagesCount: {}, activeUsers: {} });

            mockContext.eventBus.emit('chatMessage', { userId: 10, msg: { platform: 'twitch', author: 'Alice' } });
            mockContext.eventBus.emit('chatMessage', { userId: 10, msg: { platform: 'twitch', author: 'Bob' } });
            mockContext.eventBus.emit('chatMessage', { userId: 10, msg: { platform: 'twitch', author: 'Alice' } }); // Doublon intentionnel

            const session = plugin.sessions.get(10);
            expect(session.messagesCount['twitch']).toBe(3);
            expect(session.activeUsers['twitch'].size).toBe(2); // Alice et Bob seulement
        });
    });

    describe('Sondage des métriques (Tick)', () => {
        it('devrait fusionner les audiences et les logs, puis réinitialiser les compteurs', async () => {
            plugin.sessions.set(1, { 
                sessionId: 99, 
                messagesCount: { twitch: 10 }, 
                mediaPlayedCount: { youtube: 2 }, 
                activeUsers: { twitch: new Set(['User1', 'User2']) } 
            });

            await plugin._collectMetricsTick(1, 99);

            // Vérification de la base de données (Log Twitch)
            expect(mockContext.db.logStreamMetric).toHaveBeenCalledWith(
                99, 'twitch', 'Elden Ring', 150, 2, 10, 0
            );

            // Vérification de la base de données (Log YouTube)
            expect(mockContext.db.logStreamMetric).toHaveBeenCalledWith(
                99, 'youtube', 'Just Chatting', 50, 0, 0, 2
            );

            // Vérification de l'émission WebSocket avec l'audience cumulée (150 + 50)
            expect(mockContext.sockets.io.to).toHaveBeenCalledWith('user_room_1');
            expect(mockContext.sockets.io.emit).toHaveBeenCalledWith('stream-metrics-update', { 
                totalViewers: 200, 
                gameName: 'Elden Ring' 
            });

            // Vérification de la remise à zéro
            const session = plugin.sessions.get(1);
            expect(session.messagesCount).toEqual({});
            expect(session.mediaPlayedCount).toEqual({});
        });
    });

    describe('Manifeste Multi-pages', () => {
        it('devrait retourner un tableau contenant les 5 vues analytiques', () => {
            const manifest = plugin.getManifest();
            expect(Array.isArray(manifest)).toBe(true);
            expect(manifest.length).toBe(5);
            expect(manifest[0].id).toBe('analytics_sessions');
            expect(manifest[4].id).toBe('analytics_conversion');
        });
    });
});
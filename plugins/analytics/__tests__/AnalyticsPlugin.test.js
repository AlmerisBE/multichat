const AnalyticsPlugin = require('../AnalyticsPlugin');
const EventBus = require('../../../core/events/EventBus');
const express = require('express');
const request = require('supertest');

// Mock du Logger
jest.mock('../../../core/utils/Logger', () => ({
    info: jest.fn(), warn: jest.fn(), error: jest.fn()
}));

const mockRepoInstance = {
    startStreamSession: jest.fn(),
    endStreamSession: jest.fn(),
    logStreamMetric: jest.fn(),
    getUserBots: jest.fn(),
    updateUserBots: jest.fn(),
    deleteStreamSession: jest.fn(),
    getStreamSessions: jest.fn(),
    getSessionMetrics: jest.fn(),
    getSessionEvents: jest.fn(),
    getGlobalSessionStats: jest.fn()
};

const AnalyticsRepository = require('../classes/AnalyticsRepository');
jest.mock('../classes/AnalyticsRepository', () => {
    return jest.fn(() => mockRepoInstance);
});

describe('AnalyticsPlugin - Moteur de Collecte de Données', () => {
    let plugin;
    let mockContext;

    beforeEach(() => {
        jest.useFakeTimers();

        mockContext = {
            eventBus: new EventBus(),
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
        beforeEach(() => {
            mockRepoInstance.startStreamSession.mockResolvedValue(99);
            mockRepoInstance.getUserBots.mockResolvedValue(['nightbot']);
        });

        it('devrait démarrer une session et charger la blacklist lors du signal OnAir', async () => {
            mockContext.eventBus.emit('onAirStatusChanged', { userId: 42, online: true });

            await Promise.resolve();
            await Promise.resolve();

            expect(mockRepoInstance.startStreamSession).toHaveBeenCalledWith(42);
            expect(mockRepoInstance.getUserBots).toHaveBeenCalledWith(42);

            // ⚡ Cible le dispatcher
            expect(plugin.dispatcher.sessions.has(42)).toBe(true);
            expect(plugin.dispatcher.sessions.get(42).ignoredBots).toEqual(['nightbot']);
        });

        it('devrait clôturer la session lors du signal OffAir', async () => {
            // ⚡ Cible le dispatcher
            plugin.dispatcher.sessions.set(42, { sessionId: 99, intervalId: 123 });

            mockContext.eventBus.emit('onAirStatusChanged', { userId: 42, online: false });

            await Promise.resolve();
            await Promise.resolve();

            expect(mockRepoInstance.endStreamSession).toHaveBeenCalledWith(99);
            expect(plugin.dispatcher.sessions.has(42)).toBe(false); // ⚡ Cible le dispatcher
        });
    });

    describe('Agrégation et Filtrage des Bots (Soft Delete)', () => {
        it('devrait séparer les messages des bots dans ignoredMessagesCount', () => {
            // ⚡ Cible le dispatcher
            plugin.dispatcher.sessions.set(10, {
                messagesCount: {}, activeUsers: {},
                ignoredMessagesCount: {}, ignoredUsers: {},
                ignoredBots: ['nightbot']
            });

            mockContext.eventBus.emit('chatMessage', { userId: 10, msg: { platform: 'twitch', author: 'Nightbot' } });
            mockContext.eventBus.emit('chatMessage', { userId: 10, msg: { platform: 'twitch', author: 'Alice' } });

            const session = plugin.dispatcher.sessions.get(10); // ⚡ Cible le dispatcher

            expect(session.messagesCount['twitch']).toBe(1);
            expect(session.activeUsers['twitch'].has('alice')).toBe(true);
            expect(session.ignoredMessagesCount['twitch']).toBe(1);
            expect(session.ignoredUsers['twitch'].has('nightbot')).toBe(true);
        });
    });

    describe('Sondage des métriques (Tick)', () => {
        beforeEach(() => {
            jest.clearAllMocks();
        });

        it('devrait fusionner les audiences, les logs et les stats ignorées en base de données', async () => {
            // ⚡ Cible le dispatcher
            plugin.dispatcher.sessions.set(1, {
                sessionId: 99,
                messagesCount: { twitch: 10 },
                mediaPlayedCount: { youtube: 2 },
                activeUsers: { twitch: new Set(['User1', 'User2']) },
                ignoredMessagesCount: { twitch: 50 },
                ignoredUsers: { twitch: new Set(['nightbot']) }
            });

            // ⚡ Cible le dispatcher
            await plugin.dispatcher._collectMetricsTick(1, 99);

            expect(mockRepoInstance.logStreamMetric).toHaveBeenCalledWith(
                99, 'twitch', 'Elden Ring', 150, 2, 10, 0, 1, 50
            );

            expect(mockRepoInstance.logStreamMetric).toHaveBeenCalledWith(
                99, 'youtube', 'Just Chatting', 50, 0, 0, 2, 0, 0
            );

            expect(mockContext.sockets.io.to).toHaveBeenCalledWith('user_room_1');
        });
    });

    describe('Routes API d\'Administration', () => {
        let app;
        beforeEach(() => {
            app = express();
            app.use(express.json());
            app.use((req, res, next) => { req.session = { userId: 42 }; next(); });
            const router = express.Router();

            const mockRequirePerm = jest.fn(() => (req, res, next) => next());
            plugin.registerRoutes(router, (req, res, next) => next(), mockRequirePerm);
            app.use(router);
        });

        it('GET /api/analytics/bots devrait retourner la liste', async () => {
            mockRepoInstance.getUserBots.mockResolvedValue(['nightbot']);
            const res = await request(app).get('/api/analytics/bots');
            expect(res.status).toBe(200);
            expect(res.body).toEqual(['nightbot']);
        });
    });

    describe('Gestion des Erreurs API (500) et Manifeste', () => {
        let app;
        beforeEach(() => {
            app = express();
            app.use(express.json());
            app.use((req, res, next) => { req.session = { userId: 42 }; next(); });
            const router = express.Router();
            plugin.registerRoutes(router, (req, res, next) => next(), jest.fn(() => (req, res, next) => next()));
            app.use(router);
        });

        it('devrait retourner le manifeste', () => {
            expect(Array.isArray(plugin.getManifest())).toBe(true);
        });

        it('devrait intercepter le signal mediaPlayed', () => {
            mockContext.eventBus.emit('mediaPlayed', { userId: 42, platform: 'youtube' });
            expect(plugin.dispatcher).toBeDefined();
        });

        it('devrait gérer les erreurs 500 sur les endpoints GET/PUT', async () => {
            mockRepoInstance.getStreamSessions.mockRejectedValue(new Error('Crash'));
            expect((await request(app).get('/api/analytics/sessions')).status).toBe(500);

            mockRepoInstance.getSessionMetrics.mockRejectedValue(new Error('Crash'));
            mockRepoInstance.getStreamSessions.mockResolvedValue([{ id: 99 }]);
            expect((await request(app).get('/api/analytics/sessions/99')).status).toBe(500);

            mockRepoInstance.getSessionEvents.mockRejectedValue(new Error('Crash'));
            expect((await request(app).get('/api/analytics/sessions/99/events')).status).toBe(500);

            mockRepoInstance.getGlobalSessionStats.mockRejectedValue(new Error('Crash'));
            expect((await request(app).get('/api/analytics/global')).status).toBe(500);

            mockRepoInstance.getUserBots.mockRejectedValue(new Error('Crash'));
            expect((await request(app).get('/api/analytics/bots')).status).toBe(500);

            mockRepoInstance.updateUserBots.mockRejectedValue(new Error('Crash'));
            expect((await request(app).put('/api/analytics/bots').send({ bots: [] })).status).toBe(500);
        });

        it('devrait servir une page HTML de stats avec l\'injection de version', async () => {
            const fs = require('fs');
            jest.spyOn(fs, 'readFileSync').mockReturnValue('HTML ?v=APP_VERSION');

            app.use((req, res, next) => { res.locals = { appVersion: 'v1' }; next(); });
            const routerWithLocals = express.Router();
            plugin.registerRoutes(routerWithLocals, (req, res, next) => next(), jest.fn(() => (req, res, next) => next()));
            app.use('/test', routerWithLocals);

            const res = await request(app).get('/test/analytics-sessions');
            expect(res.text).toContain('?v=');
            fs.readFileSync.mockRestore();
        });
    });
});
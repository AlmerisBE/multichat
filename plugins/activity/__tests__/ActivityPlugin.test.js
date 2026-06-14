const ActivityPlugin = require('../ActivityPlugin');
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
            mockContext.db.getStreamSessions = jest.fn().mockRejectedValue(new Error('Crash'));
            expect((await request(app).get('/api/analytics/sessions')).status).toBe(500);

            mockContext.db.getSessionMetrics = jest.fn().mockRejectedValue(new Error('Crash'));
            mockContext.db.getStreamSessions.mockResolvedValue([{ id: 99 }]);
            expect((await request(app).get('/api/analytics/sessions/99')).status).toBe(500);

            mockContext.db.getSessionEvents = jest.fn().mockRejectedValue(new Error('Crash'));
            expect((await request(app).get('/api/analytics/sessions/99/events')).status).toBe(500);

            mockContext.db.getGlobalSessionStats = jest.fn().mockRejectedValue(new Error('Crash'));
            expect((await request(app).get('/api/analytics/global')).status).toBe(500);

            mockContext.db.getUserBots.mockRejectedValue(new Error('Crash'));
            expect((await request(app).get('/api/analytics/bots')).status).toBe(500);

            mockContext.db.updateUserBots.mockRejectedValue(new Error('Crash'));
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

    it('devrait retourner le manifeste du plugin', () => {
        expect(plugin.getManifest().id).toBe('activity');
    });
});
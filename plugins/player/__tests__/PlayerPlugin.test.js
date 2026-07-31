const express = require('express');
const request = require('supertest');
const PlayerPlugin = require('../PlayerPlugin');

jest.mock('../../../core/utils/Logger', () => ({
    info: jest.fn(), warn: jest.fn(), error: jest.fn()
}));

const mockRepoInstance = {
    getPlayerConfigsByUser: jest.fn(),
    createPlayerConfig: jest.fn(),
    deletePlayerConfig: jest.fn(),
    getPlayerConfigByUuid: jest.fn()
};

const PlayerRepository = require('../classes/PlayerRepository');
jest.mock('../classes/PlayerRepository', () => {
    return jest.fn(() => mockRepoInstance);
});

describe('PlayerPlugin - Gestion de la Régie et des Médias', () => {
    let app;
    let mockContext;
    let plugin;
    const testUserId = 42;

    beforeEach(() => {
        jest.clearAllMocks();

        mockContext = {
            db: {},
            platforms: {
                initializeUserSession: jest.fn().mockResolvedValue(true),
                getPlatformInstance: jest.fn(),
                userPlatforms: new Map([
                    [testUserId, new Map([
                        ['twitch', { getMedia: jest.fn().mockResolvedValue([{ type: 'twitch', id: 'clip1' }]) }],
                        ['youtube', { getMedia: jest.fn().mockResolvedValue([{ type: 'youtube', id: 'vid1' }]) }]
                    ])]
                ])
            },
            eventBus: { emit: jest.fn() }
        };

        app = express();
        app.use(express.json());
        app.use((req, res, next) => {
            req.session = { userId: testUserId };
            next();
        });

        const mockIsAuth = (req, res, next) => next();
        const mockRequirePermission = jest.fn(() => (req, res, next) => next());

        const router = express.Router();
        plugin = new PlayerPlugin(mockContext);
        
        // Mock de l'envoi de fichier statique pour éviter les erreurs de chemin
        jest.spyOn(express, 'static').mockImplementation(() => (req, res, next) => next());
        
        plugin.registerRoutes(router, mockIsAuth, mockRequirePermission);
        app.use(router);
    });

    describe('API CRUD - Gestion des Configurations', () => {
        beforeEach(() => {
            jest.clearAllMocks();
        });

        it('GET /api/players devrait lister les configurations', async () => {
            const mockConfigs = [{ id: 1, name: 'Scene BRB' }];
            mockRepoInstance.getPlayerConfigsByUser.mockResolvedValue(mockConfigs);
            const res = await request(app).get('/api/players');
            expect(res.status).toBe(200);
            expect(res.body).toEqual(mockConfigs);
        });

        it('POST /api/players devrait créer une config', async () => {
            mockRepoInstance.createPlayerConfig.mockResolvedValue({ id: 2, uuid: 'fake-uuid' });
            const res = await request(app).post('/api/players').send({ name: 'Intro' });
            expect(res.status).toBe(200);
        });

        it('DELETE /api/players/:id devrait supprimer une config', async () => {
            mockRepoInstance.deletePlayerConfig.mockResolvedValue(true);
            const res = await request(app).delete('/api/players/10');
            expect(res.status).toBe(200);
        });
    });

    describe('API Widget - Extraction Médias et Tracking', () => {
        beforeEach(() => {
            jest.clearAllMocks();
        });

        it('devrait extraire les médias (Twitch et YouTube)', async () => {
            mockRepoInstance.getPlayerConfigByUuid.mockResolvedValue({ user_id: testUserId });
            const res = await request(app).get('/api/widget/media/fake-uuid');
            expect(res.status).toBe(200);
            expect(res.body.twitchClips.length).toBe(1);
            expect(res.body.youtubeVideos.length).toBe(1);
        });

        it('devrait renvoyer 404 si config introuvable (media)', async () => {
            mockRepoInstance.getPlayerConfigByUuid.mockResolvedValue(null);
            const res = await request(app).get('/api/widget/media/fake-uuid');
            expect(res.status).toBe(404);
        });

        it('devrait traquer la lecture d\'un média via le dispatcher', async () => {
            mockRepoInstance.getPlayerConfigByUuid.mockResolvedValue({ user_id: testUserId });
            const res = await request(app).post('/api/widget/track/fake-uuid').send({ platform: 'twitch' });
            expect(res.status).toBe(200);
            expect(mockContext.eventBus.emit).toHaveBeenCalledWith('mediaPlayed', { userId: testUserId, platform: 'twitch' });
        });

        it('devrait renvoyer 404 si config introuvable (track)', async () => {
            mockRepoInstance.getPlayerConfigByUuid.mockResolvedValue(null);
            const res = await request(app).post('/api/widget/track/fake-uuid');
            expect(res.status).toBe(404);
        });

        it('devrait gérer les erreurs 500 sur tous les endpoints', async () => {
            mockRepoInstance.getPlayerConfigByUuid.mockRejectedValue(new Error('DB Crash'));
            const res1 = await request(app).get('/api/widget/media/fake-uuid');
            expect(res1.status).toBe(500);

            const res2 = await request(app).post('/api/widget/track/fake-uuid');
            expect(res2.status).toBe(500);

            mockRepoInstance.getPlayerConfigsByUser.mockRejectedValue(new Error('DB Crash'));
            const res3 = await request(app).get('/api/players');
            expect(res3.status).toBe(500);

            mockRepoInstance.createPlayerConfig.mockRejectedValue(new Error('DB Crash'));
            const res4 = await request(app).post('/api/players').send({});
            expect(res4.status).toBe(500);

            mockRepoInstance.deletePlayerConfig.mockRejectedValue(new Error('DB Crash'));
            const res5 = await request(app).delete('/api/players/1');
            expect(res5.status).toBe(500);
        });
    });

    describe('Manifeste et Vues HTML', () => {
        it('devrait retourner le manifeste', () => {
            expect(plugin.getManifest().id).toBe('player-admin');
        });
        
        // On mock le res.sendFile interne d'Express pour ces tests
        it('devrait servir les vues player-admin et widget', async () => {
            jest.spyOn(app.response, 'sendFile').mockImplementation(function() { this.sendStatus(200); });
            
            let res = await request(app).get('/player-admin');
            expect(res.status).toBe(200);

            mockRepoInstance.getPlayerConfigByUuid.mockResolvedValue(true);
            res = await request(app).get('/widget/player/fake');
            expect(res.status).toBe(200);
        });
    });
});
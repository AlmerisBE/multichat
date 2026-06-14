const express = require('express');
const request = require('supertest');
const PlayerPlugin = require('../PlayerPlugin');
const PlayerController = require('../classes/PlayerController'); // ⚡ Import du Controller

jest.mock('../../../core/utils/Logger', () => ({
    info: jest.fn(), warn: jest.fn(), error: jest.fn()
}));

describe('PlayerPlugin - Gestion de la Régie et des Médias', () => {
    let app;
    let mockContext;
    let plugin;
    const testUserId = 42;

    beforeEach(() => {
        jest.clearAllMocks();

        mockContext = {
            db: {
                getPlayerConfigsByUser: jest.fn(),
                createPlayerConfig: jest.fn(),
                deletePlayerConfig: jest.fn(),
                getPlayerConfigByUuid: jest.fn()
            },
            platforms: {
                initializeUserSession: jest.fn().mockResolvedValue(true),
                getPlatformInstance: jest.fn(),
                userPlatforms: {
                    get: jest.fn()
                }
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
        
        jest.spyOn(express, 'static').mockImplementation(() => (req, res, next) => next());
        
        plugin.registerRoutes(router, mockIsAuth, mockRequirePermission);
        app.use(router);
    });

    describe('API CRUD - Gestion des Configurations', () => {
        // ... (Ce bloc reste strictement identique, tout y passe déjà) ...
        it('GET /api/players devrait lister les configurations', async () => {
            const mockConfigs = [{ id: 1, name: 'Scene BRB' }];
            mockContext.db.getPlayerConfigsByUser.mockResolvedValue(mockConfigs);
            const res = await request(app).get('/api/players');
            expect(res.status).toBe(200);
            expect(res.body).toEqual(mockConfigs);
        });

        it('POST /api/players devrait créer une config et gérer les doublons', async () => {
            mockContext.db.createPlayerConfig.mockResolvedValue({ id: 2, uuid: 'fake-uuid' });
            const res1 = await request(app).post('/api/players').send({ name: 'Intro' });
            expect(res1.status).toBe(200);
            mockContext.db.createPlayerConfig.mockRejectedValue(new Error('UNIQUE constraint failed'));
            const res2 = await request(app).post('/api/players').send({ name: 'Intro' });
            expect(res2.status).toBe(400); 
        });

        it('DELETE /api/players/:id devrait supprimer une config', async () => {
            mockContext.db.deletePlayerConfig.mockResolvedValue(true);
            const res = await request(app).delete('/api/players/10');
            expect(res.status).toBe(200);
        });
    });

    describe('API Widget - Moteur d\'Extraction des Médias (_fetchMedia)', () => {
        const mockConfig = {
            user_id: testUserId,
            youtube_playlist_id: 'PL_YOUTUBE',
            twitch_channel: 'almeris'
        };

        let mockTwitchInst;
        let mockYoutubeInst;
        let mockUserPlatformsMap;
        let testController; // ⚡ Déclaration du contrôleur

        beforeEach(() => {
            mockTwitchInst = { getMedia: jest.fn().mockResolvedValue([{ type: 'twitch', id: 'https://twitch.tv/clip1.mp4', duration: 15 }]) };
            mockYoutubeInst = { getMedia: jest.fn().mockResolvedValue([{ type: 'youtube', id: 'dQw4w9WgXcQ' }]) };

            mockUserPlatformsMap = new Map([
                ['twitch', mockTwitchInst],
                ['youtube', mockYoutubeInst]
            ]);

            mockContext.platforms.userPlatforms.get.mockReturnValue(mockUserPlatformsMap);
            
            // ⚡ Instanciation du Controller pour tester SA méthode
            testController = new PlayerController(mockContext, {}); 
        });

        it('devrait extraire les vidéos YouTube via la délégation agnostique', async () => {
            mockUserPlatformsMap.delete('twitch');

            // ⚡ Cible le controller
            const result = await testController._fetchMedia(mockConfig);

            expect(mockYoutubeInst.getMedia).toHaveBeenCalledWith(mockConfig);
            expect(result.youtubeVideos).toEqual([{ type: 'youtube', id: 'dQw4w9WgXcQ' }]);
            expect(result.twitchClips).toEqual([]);
        });

        it('devrait extraire les clips Twitch via la délégation agnostique', async () => {
            mockUserPlatformsMap.delete('youtube');

            // ⚡ Cible le controller
            const result = await testController._fetchMedia(mockConfig);

            expect(mockTwitchInst.getMedia).toHaveBeenCalledWith(mockConfig);
            expect(result.twitchClips).toEqual([{ type: 'twitch', id: 'https://twitch.tv/clip1.mp4', duration: 15 }]);
            expect(result.youtubeVideos).toEqual([]);
        });
    });
});
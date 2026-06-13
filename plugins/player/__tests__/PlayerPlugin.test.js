const express = require('express');
const request = require('supertest');
const PlayerPlugin = require('../PlayerPlugin');

// 🤫 Mock du Logger pour garder la console propre pendant l'exécution de Jest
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

        // 1. Préparation du Contexte Factice Aligneur avec la Boucle Agnostique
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
                // ⚡ NOUVEAU : Mock du stockage des sessions de plateformes en RAM
                userPlatforms: {
                    get: jest.fn()
                }
            },
            eventBus: {
                emit: jest.fn()
            }
        };

        // 2. Préparation d'une mini-app Express isolée
        app = express();
        app.use(express.json());
        
        // Middleware de simulation de session Express
        app.use((req, res, next) => {
            req.session = { userId: testUserId };
            next();
        });

        // Faux middlewares d'authentification et de permissions (laissés passants)
        const mockIsAuth = (req, res, next) => next();
        const mockRequirePermission = jest.fn(() => (req, res, next) => next());

        // 3. Injection du routeur et instanciation du Plugin
        const router = express.Router();
        plugin = new PlayerPlugin(mockContext);
        
        // On court-circuite express.static pour éviter les erreurs de chemins sous Jest
        jest.spyOn(express, 'static').mockImplementation(() => (req, res, next) => next());
        
        plugin.registerRoutes(router, mockIsAuth, mockRequirePermission);
        app.use(router);
    });

    // ==========================================================================
    // 🧪 BLOC A : LE CRUD DE L'API REST (Inchangé et toujours valide)
    // ==========================================================================
    describe('API CRUD - Gestion des Configurations', () => {
        it('GET /api/players devrait lister les configurations', async () => {
            const mockConfigs = [{ id: 1, name: 'Scene BRB' }];
            mockContext.db.getPlayerConfigsByUser.mockResolvedValue(mockConfigs);

            const res = await request(app).get('/api/players');
            
            expect(res.status).toBe(200);
            expect(res.body).toEqual(mockConfigs);
            expect(mockContext.db.getPlayerConfigsByUser).toHaveBeenCalledWith(testUserId);
        });

        it('POST /api/players devrait créer une config et gérer les doublons', async () => {
            mockContext.db.createPlayerConfig.mockResolvedValue({ id: 2, uuid: 'fake-uuid' });
            const res1 = await request(app).post('/api/players').send({ name: 'Intro' });
            expect(res1.status).toBe(200);
            expect(res1.body).toEqual({ success: true, id: 2, uuid: 'fake-uuid' });

            mockContext.db.createPlayerConfig.mockRejectedValue(new Error('UNIQUE constraint failed'));
            const res2 = await request(app).post('/api/players').send({ name: 'Intro' });
            expect(res2.status).toBe(400); 
        });

        it('DELETE /api/players/:id devrait supprimer une config', async () => {
            mockContext.db.deletePlayerConfig.mockResolvedValue(true);
            const res = await request(app).delete('/api/players/10');
            
            expect(res.status).toBe(200);
            expect(res.body).toEqual({ success: true });
            expect(mockContext.db.deletePlayerConfig).toHaveBeenCalledWith(testUserId, '10');
        });
    });

    // ==========================================================================
    // 🧪 BLOC B : LE MOTEUR D'EXTRACTION AGNOSTIQUE (_fetchMedia)
    // ==========================================================================
    describe('API Widget - Moteur d\'Extraction des Médias (_fetchMedia)', () => {
        const mockConfig = {
            user_id: testUserId,
            youtube_playlist_id: 'PL_YOUTUBE',
            twitch_channel: 'almeris'
        };

        let mockTwitchInst;
        let mockYoutubeInst;
        let mockUserPlatformsMap;

        beforeEach(() => {
            // On prépare des faux modules de plateformes possédant la nouvelle méthode contractuelle
            mockTwitchInst = {
                getMedia: jest.fn().mockResolvedValue([{ type: 'twitch', id: 'https://twitch.tv/clip1.mp4', duration: 15 }])
            };
            
            mockYoutubeInst = {
                getMedia: jest.fn().mockResolvedValue([{ type: 'youtube', id: 'dQw4w9WgXcQ' }])
            };

            // On simule la Map retournée par le PlatformManager
            mockUserPlatformsMap = new Map([
                ['twitch', mockTwitchInst],
                ['youtube', mockYoutubeInst]
            ]);

            mockContext.platforms.userPlatforms.get.mockReturnValue(mockUserPlatformsMap);
        });

        it('devrait extraire les vidéos YouTube via la délégation agnostique', async () => {
            // On simule que seul le module YouTube est actif pour cet utilisateur
            mockUserPlatformsMap.delete('twitch');

            const result = await plugin._fetchMedia(mockConfig);

            expect(mockYoutubeInst.getMedia).toHaveBeenCalledWith(mockConfig);
            expect(result.youtubeVideos).toEqual([{ type: 'youtube', id: 'dQw4w9WgXcQ' }]);
            expect(result.twitchClips).toEqual([]);
        });

        it('devrait extraire les clips Twitch via la délégation agnostique', async () => {
            // On simule que seul le module Twitch est actif pour cet utilisateur
            mockUserPlatformsMap.delete('youtube');

            const result = await plugin._fetchMedia(mockConfig);

            expect(mockTwitchInst.getMedia).toHaveBeenCalledWith(mockConfig);
            expect(result.twitchClips).toEqual([{ type: 'twitch', id: 'https://twitch.tv/clip1.mp4', duration: 15 }]);
            expect(result.youtubeVideos).toEqual([]);
        });
    });
});
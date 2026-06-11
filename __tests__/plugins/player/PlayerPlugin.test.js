const express = require('express');
const request = require('supertest');
const axios = require('axios');
const PlayerPlugin = require('../../../plugins/player/PlayerPlugin');

// 🛑 MOCKS EXTERNES
jest.mock('axios'); // On garde axios pour simuler l'appel GQL (non-officiel)

// 🤫 Mock du Logger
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

        // 1. Préparation du Contexte Factice (Mis à jour pour la nouvelle architecture)
        mockContext = {
            db: {
                getPlayerConfigsByUser: jest.fn(),
                createPlayerConfig: jest.fn(),
                deletePlayerConfig: jest.fn(),
                getPlayerConfigByUuid: jest.fn()
            },
            platforms: {
                initializeUserSession: jest.fn().mockResolvedValue(true), // ⚡ Ajouté
                getPlatformInstance: jest.fn() // ⚡ Ajouté
            },
            eventBus: {
                emit: jest.fn()
            }
        };

        // 2. Préparation d'une mini-app Express
        app = express();
        app.use(express.json());
        
        // Middleware de simulation de session Express
        app.use((req, res, next) => {
            req.session = { userId: testUserId };
            next();
        });

        // Faux middleware d'authentification
        const mockIsAuth = (req, res, next) => next();

        // 3. Injection du routeur
        const router = express.Router();
        plugin = new PlayerPlugin(mockContext);
        
        // On intercepte express.static pour ne pas planter sur les chemins de fichiers dans Jest
        jest.spyOn(express, 'static').mockImplementation(() => (req, res, next) => next());
        
        plugin.registerRoutes(router, mockIsAuth);
        app.use(router);
    });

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

    describe('API Widget - Moteur d\'Extraction des Médias (_fetchMedia)', () => {
        const mockConfig = {
            user_id: testUserId,
            youtube_playlist_id: 'PL_YOUTUBE',
            twitch_channel: 'almeris'
        };

        let mockTwitchInst;
        let mockYoutubeInst;

        beforeEach(() => {
            // ⚡ Création des faux ApiClients unifiés
            mockTwitchInst = {
                apiClient: { get: jest.fn() }
            };
            
            mockYoutubeInst = {
                apiClient: { getClient: jest.fn() }
            };

            // Le PlatformManager renvoie nos faux clients
            mockContext.platforms.getPlatformInstance.mockImplementation((id, platform) => {
                if (platform === 'twitch') return mockTwitchInst;
                if (platform === 'youtube') return mockYoutubeInst;
                return null;
            });
        });

        it('devrait extraire les vidéos YouTube de la playlist', async () => {
            // Simulation de la réponse du nouveau YouTubeApiClient
            const mockYoutubeClient = {
                playlistItems: {
                    list: jest.fn().mockResolvedValue({
                        data: { items: [{ contentDetails: { videoId: 'dQw4w9WgXcQ' } }] }
                    })
                }
            };
            mockYoutubeInst.apiClient.getClient.mockResolvedValue(mockYoutubeClient);

            // On désactive Twitch pour ce test
            const result = await plugin._fetchMedia({ ...mockConfig, twitch_channel: null });

            expect(result.youtubeVideos).toEqual([{ type: 'youtube', id: 'dQw4w9WgXcQ' }]);
            expect(mockYoutubeClient.playlistItems.list).toHaveBeenCalledWith(expect.objectContaining({
                playlistId: 'PL_YOUTUBE',
                maxResults: 50
            }));
        });

        it('devrait extraire les MP4 Twitch via requêtes Helix et GQL (VAP/Legacy)', async () => {
            // 1. Mock du nouveau TwitchApiClient (Méthode get unifiée)
            mockTwitchInst.apiClient.get
                .mockResolvedValueOnce({ data: { data: [{ id: '9999' }] } }) // Appel 1 : /users
                .mockResolvedValueOnce({ data: { data: [{ id: 'clip1', thumbnail_url: 'https://clips.twitch.tv/old-preview-480.jpg', duration: 15 }] } }); // Appel 2 : /clips
            
            // 2. Mock GQL (Celui-ci utilise toujours axios en direct car non-officiel)
            axios.post.mockResolvedValueOnce({
                data: [{
                    data: {
                        clip: {
                            playbackAccessToken: {
                                signature: 'sig123',
                                value: JSON.stringify({ clip_uri: 'https://production.twitch.tv/1080/index.mp4' })
                            }
                        }
                    }
                }]
            });

            // On désactive YouTube pour ce test
            const result = await plugin._fetchMedia({ ...mockConfig, youtube_playlist_id: null });

            expect(result.twitchClips).toHaveLength(1);
            expect(result.twitchClips[0]).toEqual({
                type: 'twitch',
                id: 'https://production.twitch.tv/1080/index.mp4?sig=sig123&token=%7B%22clip_uri%22%3A%22https%3A%2F%2Fproduction.twitch.tv%2F1080%2Findex.mp4%22%7D',
                fallback_id: 'https://production.twitch.tv/720/index.mp4?sig=sig123&token=%7B%22clip_uri%22%3A%22https%3A%2F%2Fproduction.twitch.tv%2F1080%2Findex.mp4%22%7D',
                duration: 15
            });
        });
    });
});
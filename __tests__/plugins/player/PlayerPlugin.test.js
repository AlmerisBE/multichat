const express = require('express');
const request = require('supertest');
const axios = require('axios');
const { google } = require('googleapis');
const PlayerPlugin = require('../../../plugins/player/PlayerPlugin');

// 🛑 MOCKS EXTERNES
jest.mock('axios');
jest.mock('googleapis', () => ({
    google: {
        auth: { OAuth2: jest.fn().mockImplementation(() => ({ setCredentials: jest.fn() })) },
        youtube: jest.fn()
    }
}));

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

        // 1. Préparation du Contexte Factice
        mockContext = {
            db: {
                getPlayerConfigsByUser: jest.fn(),
                createPlayerConfig: jest.fn(),
                deletePlayerConfig: jest.fn(),
                getPlayerConfigByUuid: jest.fn(),
                getTokens: jest.fn()
            },
            platforms: {
                masterInstances: new Map() // Pour tester le rafraîchissement Twitch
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
            // Succès
            mockContext.db.createPlayerConfig.mockResolvedValue({ id: 2, uuid: 'fake-uuid' });
            const res1 = await request(app).post('/api/players').send({ name: 'Intro' });
            expect(res1.status).toBe(200);
            expect(res1.body).toEqual({ success: true, id: 2, uuid: 'fake-uuid' });

            // Échec (Doublon)
            mockContext.db.createPlayerConfig.mockRejectedValue(new Error('UNIQUE constraint failed'));
            const res2 = await request(app).post('/api/players').send({ name: 'Intro' });
            expect(res2.status).toBe(400); // 400 Bad Request attendu grâce à ta logique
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

        beforeEach(() => {
            // On simule la présence de jetons d'accès pour les deux plateformes
            mockContext.db.getTokens.mockImplementation((userId, platform) => {
                if (platform === 'youtube') return { access_token: 'yt_token' };
                if (platform === 'twitch') return { access_token: 'tw_token', refresh_token: 'tw_refresh' };
                return null;
            });
        });

        it('devrait extraire les vidéos YouTube de la playlist', async () => {
            // Simulation de l'API Google
            const mockList = jest.fn().mockResolvedValue({
                data: { items: [{ contentDetails: { videoId: 'dQw4w9WgXcQ' } }] }
            });
            google.youtube.mockReturnValue({ playlistItems: { list: mockList } });

            // On désactive Twitch pour ce test
            const result = await plugin._fetchMedia({ ...mockConfig, twitch_channel: null });

            expect(result.youtubeVideos).toEqual([{ type: 'youtube', id: 'dQw4w9WgXcQ' }]);
            expect(mockList).toHaveBeenCalledWith(expect.objectContaining({
                playlistId: 'PL_YOUTUBE',
                maxResults: 50
            }));
        });

        it('devrait extraire les MP4 Twitch via requêtes Helix et GQL (VAP/Legacy)', async () => {
            // Désactivation de YouTube pour isoler Twitch
            google.youtube.mockReturnValue({ playlistItems: { list: jest.fn().mockResolvedValue({}) } });

            // 1. Mock Helix (Récupération ID Broadcaster)
            axios.get.mockResolvedValueOnce({ data: { data: [{ id: '9999' }] } });
            
            // 2. Mock Helix (Récupération de la liste des clips)
            axios.get.mockResolvedValueOnce({ data: { data: [{ id: 'clip1', thumbnail_url: 'https://clips.twitch.tv/old-preview-480.jpg', duration: 15 }] } });
            
            // 3. Mock GQL (Récupération de la signature VAP)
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

            const result = await plugin._fetchMedia({ ...mockConfig, youtube_playlist_id: null });

            expect(result.twitchClips).toHaveLength(1);
            expect(result.twitchClips[0]).toEqual({
                type: 'twitch',
                id: 'https://production.twitch.tv/1080/index.mp4?sig=sig123&token=%7B%22clip_uri%22%3A%22https%3A%2F%2Fproduction.twitch.tv%2F1080%2Findex.mp4%22%7D',
                fallback_id: 'https://production.twitch.tv/720/index.mp4?sig=sig123&token=%7B%22clip_uri%22%3A%22https%3A%2F%2Fproduction.twitch.tv%2F1080%2Findex.mp4%22%7D',
                duration: 15
            });
        });

        it('devrait tenter un rafraîchissement OAuth si l\'API Twitch renvoie 401', async () => {
            // Création d'un faux manager Twitch pour simuler le refresh
            const mockTwitchManager = {
                oauthManager: { refreshAccessToken: jest.fn().mockResolvedValue(true) }
            };
            mockContext.platforms.masterInstances.set('twitch', mockTwitchManager);

            // Simulation : L'API Twitch rejette la requête avec une 401
            axios.get.mockRejectedValueOnce({ response: { status: 401 } });
            
            // Simulation : La seconde tentative (après refresh) fonctionne
            axios.get.mockResolvedValueOnce({ data: { data: [{ id: '9999' }] } }); // User ID
            axios.get.mockResolvedValueOnce({ data: { data: [] } }); // Liste vide de clips pour abréger

            await plugin._fetchMedia({ user_id: testUserId, twitch_channel: 'almeris' });

            // On vérifie que la mécanique de survie s'est bien déclenchée
            expect(mockTwitchManager.oauthManager.refreshAccessToken).toHaveBeenCalledWith(testUserId, 'tw_refresh');
        });
    });
});
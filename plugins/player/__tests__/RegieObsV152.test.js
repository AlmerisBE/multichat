const express = require('express');
const request = require('supertest');
const TwitchPlatform = require('../../../platforms/twitch/TwitchPlatform');
const YouTubePlatform = require('../../../platforms/youtube/YouTubePlatform');
const PlayerPlugin = require('../PlayerPlugin');
const AnalyticsDispatcher = require('../../analytics/classes/AnalyticsDispatcher');
const EventBus = require('../../../core/events/EventBus');
const axios = require('axios');

jest.mock('../../../core/utils/Logger', () => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn()
}));

describe('Correctifs v1.5.2 - Régie OBS, Clips Twitch & Shorts YouTube', () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    describe('YouTubePlatform - Durées ISO-8601, Shorts UUSH/@handle et filtrage embeddable', () => {
        it('devrait convertir correctement les durées ISO-8601 (Shorts et vidéos longues)', () => {
            expect(YouTubePlatform.parseIsoDurationSeconds('PT48S')).toBe(48);
            expect(YouTubePlatform.parseIsoDurationSeconds('PT1M30S')).toBe(90);
            expect(YouTubePlatform.parseIsoDurationSeconds('PT2M')).toBe(120);
            expect(YouTubePlatform.parseIsoDurationSeconds('P0D')).toBe(0);
        });

        it('devrait normaliser les URLs de playlists, chaînes UC... (Shorts UUSH) et @handles', () => {
            expect(YouTubePlatform.normalizePlaylistInput('https://www.youtube.com/playlist?list=PL0gI1234567890')).toBe('PL0gI1234567890');
            expect(YouTubePlatform.normalizePlaylistInput('UC1234567890123456789012')).toBe('UUSH1234567890123456789012');
            expect(YouTubePlatform.normalizePlaylistInput('https://www.youtube.com/channel/UC1234567890123456789012/shorts')).toBe('UUSH1234567890123456789012');
            expect(YouTubePlatform.normalizePlaylistInput('https://www.youtube.com/channel/UC1234567890123456789012/videos')).toBe('UU1234567890123456789012');
            expect(YouTubePlatform.normalizePlaylistInput('https://www.youtube.com/@almeris/shorts')).toBe('HANDLE_SHORTS:@almeris');
            expect(YouTubePlatform.normalizePlaylistInput('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toBe('SINGLE_VIDEO:dQw4w9WgXcQ');
        });

        it('devrait filtrer les Shorts privés/non intégrables/lives et attacher la durée réelle', async () => {
            const yt = new YouTubePlatform({ enabled: true }, { eventBus: new EventBus(), db: {} }, 5);
            const mockYoutubeSdk = {
                channels: {
                    list: jest.fn().mockResolvedValue({
                        data: { items: [{ id: 'UCabcdefghijklmnopqrstuv' }] }
                    })
                },
                playlistItems: {
                    list: jest.fn().mockResolvedValue({
                        data: {
                            items: [
                                { contentDetails: { videoId: 'shortOk1' }, status: { privacyStatus: 'public' } },
                                { contentDetails: { videoId: 'shortNoEmbed' }, status: { privacyStatus: 'public' } },
                                { contentDetails: { videoId: 'shortPrivate' }, status: { privacyStatus: 'private' } },
                                { contentDetails: { videoId: 'liveStream1' }, status: { privacyStatus: 'public' } }
                            ]
                        }
                    })
                },
                videos: {
                    list: jest.fn().mockResolvedValue({
                        data: {
                            items: [
                                { id: 'shortOk1', contentDetails: { duration: 'PT58S' }, status: { privacyStatus: 'public', embeddable: true } },
                                { id: 'shortNoEmbed', contentDetails: { duration: 'PT45S' }, status: { privacyStatus: 'public', embeddable: false } },
                                { id: 'liveStream1', contentDetails: { duration: 'P0D' }, status: { privacyStatus: 'public', embeddable: true } }
                            ]
                        }
                    })
                }
            };
            jest.spyOn(yt.apiClient, 'getClient').mockResolvedValue(mockYoutubeSdk);

            const media = await yt.getMedia({ youtube_playlist_id: '@almeris' });

            expect(mockYoutubeSdk.playlistItems.list).toHaveBeenCalledWith(
                expect.objectContaining({ playlistId: 'UUSHabcdefghijklmnopqrstuv' })
            );
            expect(media).toEqual([
                { type: 'youtube', id: 'shortOk1', duration: 58 }
            ]);
        });
    });

    describe('TwitchPlatform - Normalisation chaîne, videoQualities GQL et expiration des jetons', () => {
        it('devrait normaliser les URLs et handles Twitch', () => {
            expect(TwitchPlatform.normalizeChannelInput('https://www.twitch.tv/Almeris/clips?filter=clips')).toBe('almeris');
            expect(TwitchPlatform.normalizeChannelInput('@Almeris')).toBe('almeris');
            expect(TwitchPlatform.normalizeChannelInput('https://evil.com/not valid!')).toBe('');
        });

        it('devrait extraire 1080p + repli 720p via videoQualities et ignorer les miniatures SlugV2 sans jeton valide', async () => {
            const twitch = new TwitchPlatform({ enabled: true }, { eventBus: new EventBus(), db: {} }, 5);
            const futureExp = Math.floor((Date.now() + 30 * 60 * 1000) / 1000);

            jest.spyOn(twitch.apiClient, 'get').mockImplementation(async (endpoint) => {
                if (endpoint === '/users') return { data: { data: [{ id: '12345' }] } };
                if (endpoint === '/clips') {
                    return {
                        data: {
                            data: [
                                { id: 'SlugValid', duration: 28, thumbnail_url: 'https://static-cdn.jtvnw.net/twitch-clips-thumbnails-prod/SlugValid/index.jpg' },
                                { id: 'SlugBroken', duration: 15, thumbnail_url: 'https://static-cdn.jtvnw.net/twitch-clips-thumbnails-prod/SlugBroken/index.jpg' }
                            ]
                        }
                    };
                }
                return { data: { data: [] } };
            });

            jest.spyOn(axios, 'post').mockResolvedValue({
                data: [
                    {
                        data: {
                            clip: {
                                videoQualities: [
                                    { quality: '720', frameRate: 60, sourceURL: 'https://clips.twitchcdn.net/v2/media/SlugValid/720.mp4' },
                                    { quality: '1080', frameRate: 60, sourceURL: 'https://clips.twitchcdn.net/v2/media/SlugValid/1080.mp4' }
                                ],
                                playbackAccessToken: {
                                    signature: 'sig123',
                                    value: JSON.stringify({ clip_slug: 'SlugValid', expires: futureExp })
                                }
                            }
                        }
                    },
                    { data: { clip: null } }
                ]
            });

            const clips = await twitch.getMedia({ twitch_channel: 'https://twitch.tv/Almeris' });

            expect(clips).toHaveLength(1);
            expect(clips[0].id).toContain('1080.mp4?sig=sig123');
            expect(clips[0].fallback_id).toContain('720.mp4?sig=sig123');
            expect(clips[0].duration).toBe(28);
            expect(clips[0].expiresAt).toBe(futureExp * 1000);
        });
    });

    describe('PlayerPlugin & AnalyticsDispatcher - Sécurité widget_key / is_banned et persistance mediaPlayedCount', () => {
        it('devrait bloquer un compte suspendu, valider ?key= et rejeter les plateformes invalides sur /api/widget/track/:uuid', async () => {
            const dbRow = { is_banned: 0, widget_key: 'secret-key-abc' };
            const mockContext = {
                db: {
                    get: jest.fn(async (sql) => {
                        if (sql.includes('FROM player_configs')) return { id: 1, uuid: 'u-1', user_id: 99, twitch_channel: 'almeris' };
                        if (sql.includes('FROM users')) return dbRow;
                        return null;
                    })
                },
                platforms: {
                    initializeUserSession: jest.fn().mockResolvedValue(true),
                    userPlatforms: new Map([[99, new Map()]])
                },
                eventBus: new EventBus()
            };

            const app = express();
            app.use(express.json());
            const router = express.Router();
            const plugin = new PlayerPlugin(mockContext);
            jest.spyOn(express, 'static').mockImplementation(() => (req, res, next) => next());
            plugin.registerRoutes(router, (req, res, next) => next(), () => (req, res, next) => next());
            app.use(router);

            // Clé erronée -> 403
            const badKeyRes = await request(app).get('/api/widget/media/u-1?key=wrong-key');
            expect(badKeyRes.status).toBe(403);

            // Bonne clé -> 200 & session initialisée en mode passif { connectLive: false }
            const okKeyRes = await request(app).get('/api/widget/media/u-1?key=secret-key-abc');
            expect(okKeyRes.status).toBe(200);
            expect(mockContext.platforms.initializeUserSession).toHaveBeenCalledWith(99, { connectLive: false });

            // Plateforme invalide / prototype pollution -> 400
            const protoRes = await request(app)
                .post('/api/widget/track/u-1?key=secret-key-abc')
                .send({ platform: '__proto__' });
            expect(protoRes.status).toBe(400);

            // Compte banni -> 403
            dbRow.is_banned = 1;
            const bannedRes = await request(app).get('/api/widget/media/u-1?key=secret-key-abc');
            expect(bannedRes.status).toBe(403);
        });

        it('devrait persister mediaPlayedCount même pour une plateforme hors-antenne (ex: Shorts YouTube pendant un live Twitch)', async () => {
            const loggedRows = [];
            const ctx = {
                db: {},
                eventBus: new EventBus(),
                platforms: {
                    getMetrics: jest.fn().mockResolvedValue({
                        twitch: { viewers: 35, gameName: 'FFXIV' }
                    })
                },
                sockets: {
                    io: { to: jest.fn().mockReturnThis(), emit: jest.fn() }
                }
            };

            const dispatcher = new AnalyticsDispatcher(ctx);
            dispatcher.analyticsRepo = {
                logStreamMetric: jest.fn(async (...args) => loggedRows.push(args))
            };

            dispatcher.sessions.set(12, {
                sessionId: 77,
                messagesCount: {},
                mediaPlayedCount: {},
                activeUsers: {},
                ignoredMessagesCount: {},
                ignoredUsers: {},
                ignoredBots: [],
                ignoredBotsSet: new Set()
            });

            dispatcher.handleMediaPlayed(12, 'youtube');
            dispatcher.handleMediaPlayed(12, 'youtube');
            dispatcher.handleMediaPlayed(12, 'constructor'); // Doit être ignoré

            await dispatcher._collectMetricsTick(12, 77);

            const ytLog = loggedRows.find((r) => r[1] === 'youtube');
            expect(ytLog).toBeDefined();
            expect(ytLog[6]).toBe(2); // media_played_count = 2 sauvegardé !
        });
    });
});

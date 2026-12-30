const EventEmitter = require('events');
const axios = require('axios');
const { google } = require('googleapis');

jest.mock('axios');
jest.mock('googleapis', () => ({
    google: {
        auth: { OAuth2: jest.fn() },
        youtube: jest.fn()
    }
}));
jest.mock('../../../core/utils/Logger', () => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn()
}));

const YouTubeQuotaGovernor = require('../quota/YouTubeQuotaGovernor');
const YouTubeApiClient = require('../api/YouTubeApiClient');
const YouTubeOAuthManager = require('../oauth/YouTubeOAuthManager');
const YouTubeAnalyticsManager = require('../analytics/YouTubeAnalyticsManager');
const TwitchOAuthManager = require('../../twitch/oauth/TwitchOAuthManager');
const OnAirManager = require('../../../core/platforms/OnAirManager');
const PlatformManager = require('../../../core/platforms/PlatformManager');

describe('Focal v1.5.4 — Stabilité OAuth, Détection des Directs, Quota Pacer 8–10h & Pause Directs', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        YouTubeQuotaGovernor._resetSharedForTests();
        process.env.TWITCH_CLIENT_ID = 'tw-id';
        process.env.TWITCH_CLIENT_SECRET = 'tw-sec';
        process.env.TWITCH_REDIRECT_URI = 'https://focal.app/auth/twitch/callback';
        process.env.YOUTUBE_CLIENT_ID = 'yt-id';
        process.env.YOUTUBE_CLIENT_SECRET = 'yt-sec';
        process.env.YOUTUBE_REDIRECT_URI = 'https://focal.app/auth/youtube/callback';
    });

    describe('1. Quota Pacer YouTube (8–10h/j & Reset Minuit Pacific Time)', () => {
        it('devrait adapter les 4 vitesses et garantir un budget < 10 000 unités sur 10h de direct calme/mixte', async () => {
            const gov = new YouTubeQuotaGovernor(null, { dailyLimit: 10000, reserveUnits: 1800 });

            // Rafale (>= 3 messages) en mode Marathon 9h -> 12s
            const burst = gov.computeNextPollDelay({ newMessagesCount: 4, silenceDurationMs: 0, targetHours: 9 });
            expect(burst.delayMs).toBe(12000);
            expect(burst.tier).toBe('burst');

            // Activité normale (1 message) -> 16s
            const active = gov.computeNextPollDelay({ newMessagesCount: 1, silenceDurationMs: 10000, targetHours: 9 });
            expect(active.delayMs).toBe(16000);

            // Accalmie (2 min sans message) -> 28s
            const calm = gov.computeNextPollDelay({ newMessagesCount: 0, silenceDurationMs: 120 * 1000, targetHours: 9 });
            expect(calm.delayMs).toBe(28000);

            // Sommeil léger (5 min sans message) -> 45s
            const idle = gov.computeNextPollDelay({ newMessagesCount: 0, silenceDurationMs: 5 * 60 * 1000, targetHours: 9 });
            expect(idle.delayMs).toBe(45000);

            // Veille prolongée (12 min sans message) -> 60s
            const deepIdle = gov.computeNextPollDelay({ newMessagesCount: 0, silenceDurationMs: 12 * 60 * 1000, targetHours: 9 });
            expect(deepIdle.delayMs).toBe(60000);

            // Simulation d'une journée marathon de 10 heures (1h30 de discussions + 8h30 de calme)
            let simulatedMs = 0;
            const tenHoursMs = 10 * 3600 * 1000;
            while (simulatedMs < tenHoursMs) {
                const isChattingWindow = (simulatedMs % (3600 * 1000)) < (9 * 60 * 1000); // ~9 min d'échanges par heure
                const msgCount = isChattingWindow ? 1 : 0;
                const silence = isChattingWindow ? 20000 : (6 * 60 * 1000);
                await gov.recordCall('liveChatMessages.list', 5);
                const step = gov.computeNextPollDelay({
                    newMessagesCount: msgCount,
                    silenceDurationMs: silence,
                    targetHours: 9,
                    sessionElapsedMs: simulatedMs
                });
                expect(step.delayMs).not.toBeNull();
                simulatedMs += step.delayMs;
            }

            // Doit rester largement sous le plafond de 10 000 unités sur 10h complètes !
            expect(gov.unitsUsed).toBeLessThan(6500);
        });

        it('devrait activer le Budget Pacer si le tchat est très actif en continu, et couper proprement à 96%', async () => {
            const gov = new YouTubeQuotaGovernor(null, { dailyLimit: 10000, reserveUnits: 1800 });
            await gov.recordCall('liveChatMessages.list', 7600); // Déjà 7 600 unités consommées

            // Il reste peu d'unités pour tenir plusieurs heures : le pacer relève automatiquement le délai > 12s
            const paced = gov.computeNextPollDelay({
                newMessagesCount: 5,
                silenceDurationMs: 0,
                targetHours: 9,
                sessionElapsedMs: 5 * 3600 * 1000
            });
            expect(paced.delayMs).toBeGreaterThan(20000);
            expect(paced.tier).toBe('paced');

            // Disjoncteur à 96% (9 600 unités)
            await gov.recordCall('liveChatMessages.list', 2000);
            const stopped = gov.computeNextPollDelay({ newMessagesCount: 2, silenceDurationMs: 0, targetHours: 9 });
            expect(stopped.delayMs).toBeNull();
            expect(stopped.tier).toBe('quota_hard_stop');
        });
    });

    describe('2. Détection YouTube (Salles d\'attente upcoming/testing + Backoff progressif 15s -> 5m)', () => {
        it('devrait prioriser live > testing > salle d\'attente proche en 1 seule unité et appliquer le backoff progressif', async () => {
            const now = Date.now();
            const soonIso = new Date(now + 25 * 60 * 1000).toISOString();
            const nextWeekIso = new Date(now + 7 * 24 * 3600 * 1000).toISOString();

            const selectedUpcoming = YouTubeApiClient.selectBestBroadcast([
                { id: 'far-future', status: { lifeCycleStatus: 'ready' }, snippet: { liveChatId: 'chat-far', scheduledStartTime: nextWeekIso } },
                { id: 'waiting-room', status: { lifeCycleStatus: 'ready' }, snippet: { liveChatId: 'chat-soon', scheduledStartTime: soonIso } }
            ], now);
            expect(selectedUpcoming.item.id).toBe('waiting-room');
            expect(selectedUpcoming.liveChatId).toBe('chat-soon');

            const selectedLive = YouTubeApiClient.selectBestBroadcast([
                { id: 'waiting-room', status: { lifeCycleStatus: 'ready' }, snippet: { liveChatId: 'chat-soon', scheduledStartTime: soonIso } },
                { id: 'live-now', status: { lifeCycleStatus: 'live' }, snippet: { liveChatId: 'chat-live' } }
            ], now);
            expect(selectedLive.item.id).toBe('live-now');

            // Vérifie le backoff progressif (15s au 1er essai vide au lieu de bloquer 5 minutes)
            const gov = new YouTubeQuotaGovernor(null);
            const mockYt = {
                liveBroadcasts: { list: jest.fn().mockResolvedValue({ data: { items: [] } }) },
                videos: { list: jest.fn() }
            };
            const mockOAuth = {
                oauth2Client: {},
                tokens: { access_token: 'ok' },
                quotaGovernor: gov
            };
            google.youtube.mockReturnValue(mockYt);

            const apiClient = new YouTubeApiClient(7, mockOAuth);
            const firstTry = await apiClient.getActiveLiveChatId();
            expect(firstTry).toBeNull();
            expect(apiClient.cacheExpiresAt - apiClient.cacheTimestamp).toBe(15000);
            expect(mockYt.videos.list).not.toHaveBeenCalled();
            expect(gov.unitsUsed).toBe(1);

            // Analytics ne doit dépenser 0 unité si aucun live YouTube n'est actif
            const analytics = new YouTubeAnalyticsManager(7, apiClient);
            expect(await analytics.getMetrics()).toBeNull();
            expect(gov.unitsUsed).toBe(1);
        });
    });

    describe('3. Isolation OAuth Multi-Tenant & Verrou de Refresh Twitch', () => {
        it('ne devrait pas muter masterInstance lors de handleCallback YouTube et devrait préserver le refresh_token', async () => {
            const getTokenMock = jest.fn().mockResolvedValue({
                tokens: { access_token: 'new_access' } // Google omet parfois refresh_token à la reconnexion
            });
            google.auth.OAuth2.mockImplementation(() => ({
                on: jest.fn(),
                setCredentials: jest.fn(),
                generateAuthUrl: jest.fn(),
                getToken: getTokenMock
            }));
            google.youtube.mockReturnValue({
                channels: {
                    list: jest.fn().mockResolvedValue({
                        data: { items: [{ id: 'UC_ALMERIS', snippet: { title: 'Almeris', customUrl: '@almeris' } }] }
                    })
                }
            });

            const savedPayloads = [];
            const mockDb = {
                get: jest.fn().mockResolvedValue({
                    tokens_json: JSON.stringify({ refresh_token: 'kept_refresh_token', channel_id: 'UC_ALMERIS' })
                }),
                run: jest.fn(async (_sql, params) => { savedPayloads.push(params); })
            };

            // masterInstance a userId === null
            const masterYtOAuth = new YouTubeOAuthManager({ useOAuth: true }, { db: mockDb }, null);
            const ok = await masterYtOAuth.handleCallback('auth_code_123', 42);

            expect(ok).toBe(true);
            expect(masterYtOAuth.userId).toBeNull();
            expect(masterYtOAuth.tokens).toBeNull();

            const savedJson = JSON.parse(savedPayloads[savedPayloads.length - 1][2]);
            expect(savedJson.refresh_token).toBe('kept_refresh_token');
            expect(savedJson.channel_id).toBe('UC_ALMERIS');
            expect(savedJson.channel_title).toBe('Almeris');
            expect(savedJson.custom_url).toBe('@almeris');
        });

        it('devrait dédupliquer les appels concurrents à TwitchOAuthManager.refreshAccessToken', async () => {
            let resolvePost;
            axios.post.mockReturnValue(new Promise((res) => { resolvePost = res; }));

            const mockDb = { run: jest.fn().mockResolvedValue(), get: jest.fn().mockResolvedValue(null) };
            const twOAuth = new TwitchOAuthManager({ useOAuth: true }, { db: mockDb }, 42);
            twOAuth.tokens = { access_token: 'old', refresh_token: 'r1' };

            const refreshedTokens = [];
            twOAuth.on('tokens_refreshed', (t) => refreshedTokens.push(t));

            const p1 = twOAuth.refreshAccessToken(42, 'r1');
            const p2 = twOAuth.refreshAccessToken(42, 'r1');
            const p3 = twOAuth.refreshAccessToken(42, 'r1');

            resolvePost({ data: { access_token: 'fresh_tok', refresh_token: 'r2', expires_in: 14400 } });
            const results = await Promise.all([p1, p2, p3]);

            expect(results).toEqual([true, true, true]);
            expect(axios.post).toHaveBeenCalledTimes(1);
            expect(refreshedTokens).toEqual(['fresh_tok']);
        });
    });

    describe('4. État OnAir multi-sources & Pause à chaud des directs (Régie OBS préservée)', () => {
        it('ne devrait pas couper le direct global si Twitch s\'arrête alors que YouTube diffuse toujours', () => {
            let state = false;
            const userMgr = { getOnAirState: () => state, setOnAirState: (_id, s) => { state = s; } };
            const sockets = { broadcastOnAirState: jest.fn() };
            const bus = new EventEmitter();
            const onAir = new OnAirManager(userMgr, sockets, bus);

            onAir.setPlatformLiveState(1, 'twitch', true);
            onAir.setPlatformLiveState(1, 'youtube', true);
            expect(onAir.getState(1)).toBe(true);

            // Twitch s'arrête : YouTube est toujours actif -> OnAir reste TRUE !
            onAir.setPlatformLiveState(1, 'twitch', false);
            expect(onAir.getState(1)).toBe(true);

            // YouTube s'arrête à son tour -> plus aucune source active -> OnAir passe FALSE !
            onAir.setPlatformLiveState(1, 'youtube', false);
            expect(onAir.getState(1)).toBe(false);
        });

        it('setPlatformLiveEnabled(false) devrait couper les directs à chaud tout en gardant les identifiants médias Régie OBS', async () => {
            const bus = { clearUser: jest.fn(), on: jest.fn(), off: jest.fn(), emit: jest.fn() };
            const onAir = { getState: jest.fn().mockReturnValue(true), setPlatformLiveState: jest.fn() };
            const pm = new PlatformManager({ platforms: {} }, { eventBus: bus, onAirManager: onAir });

            const fakeYtInstance = {
                config: { dependsOnAir: true },
                _hasCredentials: true,
                _liveEnabled: true,
                _liveConnected: true,
                disconnectLive: jest.fn(),
                loadMediaCredentials: jest.fn().mockResolvedValue(true),
                loadUserCredentials: jest.fn().mockResolvedValue(true),
                connect: jest.fn(),
                onAirWakeUp: jest.fn()
            };

            pm.userPlatforms.set(42, new Map([['youtube', fakeYtInstance]]));
            pm.liveConnectedUsers.add(42);

            // 1. Mise en pause des directs YouTube en plein live
            await pm.setPlatformLiveEnabled(42, 'youtube', false);
            expect(fakeYtInstance._liveEnabled).toBe(false);
            expect(fakeYtInstance.disconnectLive).toHaveBeenCalledTimes(1);
            expect(fakeYtInstance.loadMediaCredentials).toHaveBeenCalledWith(42);
            expect(fakeYtInstance._hasCredentials).toBe(true); // Régie OBS Shorts maintenue !
            expect(onAir.setPlatformLiveState).toHaveBeenCalledWith(42, 'youtube', false);

            // getMetrics doit ignorer YouTube tant que les directs sont en pause
            fakeYtInstance.getMetrics = jest.fn().mockResolvedValue({ viewers: 99 });
            expect(await pm.getMetrics(42)).toEqual({});
            expect(fakeYtInstance.getMetrics).not.toHaveBeenCalled();

            // 2. Réactivation à chaud pendant que le live tourne -> reconnexion + réveil immédiat
            await pm.setPlatformLiveEnabled(42, 'youtube', true);
            expect(fakeYtInstance._liveEnabled).toBe(true);
            expect(fakeYtInstance.connect).toHaveBeenCalledTimes(1);
            expect(fakeYtInstance.onAirWakeUp).toHaveBeenCalledTimes(1);
        });
    });
});

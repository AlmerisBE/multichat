const migration019 = require('../migrations/019_chat_highlights_and_user');
const ChatRepository = require('../classes/ChatRepository');
const TwitchPlatform = require('../../../platforms/twitch/TwitchPlatform');
const YouTubePlatform = require('../../../platforms/youtube/YouTubePlatform');
const TwitchEventSubManager = require('../../../platforms/twitch/events/TwitchEventSubManager');
const AnalyticsPlugin = require('../../analytics/AnalyticsPlugin');
const EventBus = require('../../../core/events/EventBus');

jest.mock('../../../core/utils/Logger', () => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn()
}));

describe('Correctifs v1.5.1 - Outils en direct OBS (Chat, Spectateurs, Activité)', () => {
    describe('Migration 019 & ChatRepository (Isolation sessions actives & Highlights)', () => {
        it('devrait ajouter user_id, is_highlight, meta_json et l\'index composite dans la migration 019', async () => {
            const sqlCalls = [];
            const mockRun = jest.fn(async (sql) => sqlCalls.push(sql));
            await migration019.up(mockRun);

            expect(mockRun).toHaveBeenCalledTimes(4);
            expect(sqlCalls.some((s) => s.includes('ADD COLUMN user_id'))).toBe(true);
            expect(sqlCalls.some((s) => s.includes('ADD COLUMN is_highlight'))).toBe(true);
            expect(sqlCalls.some((s) => s.includes('ADD COLUMN meta_json'))).toBe(true);
            expect(sqlCalls.some((s) => s.includes('idx_chat_log_user_ts'))).toBe(true);
        });

        it('ne devrait cibler que les sessions actives (end_time IS NULL) et isoler le tampon hors-antenne', async () => {
            const executed = [];
            const mockDb = {
                get: jest.fn().mockResolvedValue(null),
                run: jest.fn(async (sql, params) => {
                    executed.push({ sql, params });
                    return { lastID: 1 };
                }),
                all: jest.fn().mockResolvedValue([
                    {
                        platform: 'youtube',
                        author: 'Donateur',
                        text: '',
                        color: '#FFD700',
                        is_highlight: 1,
                        meta_json: JSON.stringify({ type: 'superchat', amount: '10,00 €' }),
                        timestamp: 1700000000000
                    }
                ])
            };

            const repo = new ChatRepository(mockDb);
            await repo.saveMessage(7, {
                platform: 'youtube',
                author: 'Donateur',
                text: '',
                color: '#FFD700',
                isHighlight: true,
                meta: { type: 'superchat', amount: '10,00 €' },
                timestamp: 1700000000000
            });

            expect(mockDb.get.mock.calls[0][0]).toContain('end_time IS NULL');
            expect(executed[0].params[0]).toBe(7);
            expect(executed[0].params[1]).toBeNull(); // session_id NULL hors antenne
            expect(executed[0].params[6]).toBe(1); // is_highlight = 1

            const recent = await repo.getRecentMessages(7, 50);
            expect(mockDb.all.mock.calls[0][0]).toContain('session_id IS NULL');
            expect(recent).toEqual([
                {
                    platform: 'youtube',
                    author: 'Donateur',
                    text: '',
                    color: '#FFD700',
                    timestamp: 1700000000000,
                    isHighlight: true,
                    meta: { type: 'superchat', amount: '10,00 €' }
                }
            ]);
        });
    });

    describe('Propagation des Highlights (TwitchPlatform, YouTubePlatform & TwitchEventSubManager)', () => {
        it('devrait propager isHighlight et meta depuis TwitchPlatform et YouTubePlatform vers EventBus', () => {
            const bus = new EventBus();
            const received = [];
            bus.on('chatMessage', (payload) => received.push(payload));

            const ctx = { eventBus: bus, db: {} };
            const twitch = new TwitchPlatform({ enabled: true }, ctx, 11);
            const youtube = new YouTubePlatform({ enabled: true }, ctx, 11);

            twitch._handleSubManagerEvents('message', {
                author: 'BitsFan',
                text: 'cheer500 Bravo !',
                color: '#9a22b8',
                isHighlight: true,
                meta: { type: 'twitch_cheer', amount: '500 Bits' }
            });

            youtube._handleSubManagerEvents('message', {
                author: 'SuperFan',
                text: '',
                color: '#FFD700',
                isHighlight: true,
                meta: { type: 'superchat', amount: '20,00 €' }
            });

            expect(received).toHaveLength(2);
            expect(received[0].msg).toMatchObject({
                platform: 'twitch',
                isHighlight: true,
                meta: { type: 'twitch_cheer', amount: '500 Bits' }
            });
            expect(received[1].msg).toMatchObject({
                platform: 'youtube',
                isHighlight: true,
                meta: { type: 'superchat', amount: '20,00 €' }
            });
        });

        it('devrait typer channel.subscription.gift en sub_gift et gérer channel.subscription.message + broadcaster_user_name', async () => {
            const eventSub = new TwitchEventSubManager({});
            const emitted = [];
            eventSub.onStreamEvent = (ev) => emitted.push(ev);

            await eventSub._handleIncomingMessage({
                metadata: { message_type: 'notification', subscription_type: 'channel.subscription.gift' },
                payload: { event: { user_name: 'Gifter', total: 3 } }
            });

            await eventSub._handleIncomingMessage({
                metadata: { message_type: 'notification', subscription_type: 'channel.subscription.message' },
                payload: {
                    event: {
                        user_name: 'Veteran',
                        tier: '1000',
                        cumulative_months: 12,
                        message: { text: '1 an déjà !' }
                    }
                }
            });

            await eventSub._handleIncomingMessage({
                metadata: { message_type: 'notification', subscription_type: 'stream.online' },
                payload: { event: { broadcaster_user_name: 'Almeris' } }
            });

            expect(emitted[0]).toMatchObject({ type: 'sub_gift', username: 'Gifter' });
            expect(emitted[1]).toMatchObject({
                type: 'sub',
                username: 'Veteran',
                chatHighlight: { text: '1 an déjà !', meta: { type: 'twitch_sub', detail: '12 mois (Tier 1)' } }
            });
            expect(emitted[2]).toMatchObject({ type: 'live_online', username: 'Almeris' });
        });
    });

    describe('AnalyticsPlugin - Hydratation initiale des métriques OBS & exclusion isSelf', () => {
        it('devrait ignorer les messages isSelf et émettre les dernières métriques à la connexion d\'un dock OBS', async () => {
            const bus = new EventBus();
            const ctx = {
                db: {
                    run: jest.fn().mockResolvedValue({ lastID: 1 }),
                    get: jest.fn().mockResolvedValue({ ignored_bots: '[]' }),
                    all: jest.fn().mockResolvedValue([])
                },
                eventBus: bus,
                platforms: {
                    getMetrics: jest.fn().mockResolvedValue({ twitch: { viewers: 42, gameName: 'FFXIV' } })
                },
                sockets: {
                    io: { to: jest.fn().mockReturnThis(), emit: jest.fn() }
                }
            };

            const plugin = new AnalyticsPlugin(ctx);
            plugin.dispatcher.sessions.set(9, {
                sessionId: 1,
                messagesCount: {},
                mediaPlayedCount: {},
                activeUsers: {},
                ignoredMessagesCount: {},
                ignoredUsers: {},
                ignoredBots: [],
                ignoredBotsSet: new Set()
            });

            bus.emit('chatMessage', { userId: 9, msg: { platform: 'twitch', author: 'Focal (Vous)', text: 'Coucou', isSelf: true } });
            expect(plugin.dispatcher.sessions.get(9).messagesCount.twitch).toBeUndefined();

            await plugin.dispatcher._collectMetricsTick(9, 1);
            const mockSocket = { emit: jest.fn() };
            plugin.registerSocket(mockSocket, 9);

            expect(mockSocket.emit).toHaveBeenCalledWith('stream-metrics-update', {
                totalViewers: 42,
                gameName: 'FFXIV'
            });
        });
    });
});

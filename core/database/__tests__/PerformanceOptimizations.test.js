const migration018 = require('../migrations/018_performance_indexes');
const ChatRepository = require('../../../plugins/chat/classes/ChatRepository');
const LocaleBuilder = require('../../routes/classes/LocaleBuilder');
const TwitchAnalyticsManager = require('../../../platforms/twitch/analytics/TwitchAnalyticsManager');
const ViewersDispatcher = require('../../../plugins/viewers/classes/ViewersDispatcher');
const fs = require('fs');

jest.mock('../../utils/Logger', () => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn()
}));

describe('Optimisations de Performance & Refactorisation (Patch 2)', () => {
    afterEach(() => {
        jest.restoreAllMocks();
        jest.useRealTimers();
    });

    describe('Migration 018 - Index SQLite composites', () => {
        it('devrait créer les 8 index de performance SQLite avec IF NOT EXISTS', async () => {
            const executedSql = [];
            const mockRun = jest.fn(async (sql) => executedSql.push(sql));

            await migration018.up(mockRun);

            expect(mockRun).toHaveBeenCalledTimes(8);
            expect(executedSql.some((s) => s.includes('idx_stream_sessions_user_start'))).toBe(true);
            expect(executedSql.some((s) => s.includes('idx_chat_log_session_ts'))).toBe(true);
            expect(executedSql.some((s) => s.includes('idx_users_widget_key'))).toBe(true);
        });
    });

    describe('ChatRepository - Cache de session_id et rétention bornée', () => {
        it('ne devrait requêter stream_sessions qu\'une seule fois pour plusieurs messages consécutifs', async () => {
            const mockDb = {
                get: jest.fn().mockResolvedValue({ id: 55 }),
                run: jest.fn().mockResolvedValue({ lastID: 1 }),
                all: jest.fn().mockResolvedValue([])
            };
            const repo = new ChatRepository(mockDb);

            await repo.saveMessage(42, { platform: 'twitch', author: 'A', text: '1' });
            await repo.saveMessage(42, { platform: 'twitch', author: 'B', text: '2' });
            await repo.saveMessage(42, { platform: 'youtube', author: 'C', text: '3' });

            expect(mockDb.get).toHaveBeenCalledTimes(1);
            expect(mockDb.run).toHaveBeenCalledTimes(3);

            repo.invalidateSessionCache(42);
            await repo.saveMessage(42, { platform: 'twitch', author: 'D', text: '4' });
            expect(mockDb.get).toHaveBeenCalledTimes(2);
        });
    });

    describe('LocaleBuilder - Cache mémoire i18n', () => {
        it('devrait mettre en cache les dictionnaires fusionnés non vides', () => {
            jest.spyOn(fs, 'existsSync').mockReturnValue(true);
            jest.spyOn(fs, 'readdirSync').mockReturnValue(['chat']);
            const readSpy = jest.spyOn(fs, 'readFileSync').mockReturnValue('{"hello":"bonjour"}');

            const builder = new LocaleBuilder('/fake');
            const first = builder.build('fr');
            const callsAfterFirst = readSpy.mock.calls.length;

            const second = builder.build('fr');
            expect(second).toEqual(first);
            expect(readSpy.mock.calls.length).toBe(callsAfterFirst);
        });
    });

    describe('TwitchAnalyticsManager - Cache du broadcaster ID', () => {
        it('ne devrait appeler /users qu\'une seule fois sur plusieurs ticks analytiques', async () => {
            const mockApi = {
                oauthManager: { tokens: {} },
                get: jest.fn(async (endpoint) => {
                    if (endpoint === '/users') return { data: { data: [{ id: '999' }] } };
                    if (endpoint === '/streams') return { data: { data: [{ viewer_count: 120, game_name: 'Hades II' }] } };
                    return { data: { data: [] } };
                })
            };

            const analytics = new TwitchAnalyticsManager(42, mockApi);
            const m1 = await analytics.getMetrics();
            const m2 = await analytics.getMetrics();

            expect(m1).toEqual({ viewers: 120, gameName: 'Hades II' });
            expect(m2).toEqual({ viewers: 120, gameName: 'Hades II' });
            const userCalls = mockApi.get.mock.calls.filter((c) => c[0] === '/users');
            expect(userCalls.length).toBe(1);
        });
    });

    describe('ViewersDispatcher - Purge mémoire au-delà de 30 minutes', () => {
        it('devrait purger de la Map les spectateurs absents depuis plus de 30 minutes', () => {
            jest.useFakeTimers();
            const activeViewersDB = new Map();
            const mockSockets = { broadcastMemberList: jest.fn() };
            const dispatcher = new ViewersDispatcher({ sockets: mockSockets }, activeViewersDB);

            dispatcher.processMembers(1, 'twitch', ['OldViewer']);
            jest.advanceTimersByTime(31 * 60 * 1000);
            dispatcher.processMembers(1, 'twitch', ['FreshViewer']);

            const map = activeViewersDB.get(1);
            expect(map.has('twitch-oldviewer')).toBe(false);
            expect(map.has('twitch-freshviewer')).toBe(true);
        });
    });
});
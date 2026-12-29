const AnalyticsRepository = require('../classes/AnalyticsRepository');
const AnalyticsController = require('../classes/AnalyticsController');

describe('AnalyticsRepository & AnalyticsController - Intégrité des statistiques', () => {
    let mockDb;
    let repo;

    beforeEach(() => {
        mockDb = {
            run: jest.fn().mockResolvedValue({ lastID: 77 }),
            get: jest.fn(),
            all: jest.fn()
        };
        repo = new AnalyticsRepository(mockDb);
    });

    it('devrait exposer les méthodes de cycle de vie des sessions et métriques', async () => {
        const sessionId = await repo.startStreamSession(42);
        expect(sessionId).toBe(77);
        expect(mockDb.run).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO stream_sessions'), [42]);

        await repo.logStreamMetric(77, 'twitch', 'Hades', 120, 15, 40, 1, 2, 5);
        expect(mockDb.run).toHaveBeenCalledWith(
            expect.stringContaining('INSERT INTO stream_metrics_log'),
            [77, 'twitch', 'Hades', 120, 15, 40, 1, 2, 5]
        );

        await repo.endStreamSession(77);
        expect(mockDb.run).toHaveBeenCalledWith(expect.stringContaining('UPDATE stream_sessions'), [77]);
    });

    it('devrait calculer dowChart sans NaN dans getUserDetailsStats', async () => {
        mockDb.get.mockResolvedValue({ username: 'almeris', created_at: '2026-01-01', avatar: '' });
        mockDb.all
            .mockResolvedValueOnce([{ platform: 'twitch' }])
            .mockResolvedValueOnce([
                {
                    id: 1,
                    start_time: '2026-06-15T20:00:00.000Z',
                    end_time: '2026-06-15T22:00:00.000Z',
                    avg_viewers: 80,
                    total_messages: 250,
                    total_media: 3,
                    game_name: 'Elden Ring'
                }
            ]);

        const stats = await repo.getUserDetailsStats(42);

        expect(stats.kpis).toEqual({
            totalSessions: 1,
            totalMedia: 3,
            avgViewers: 80,
            avgMessages: 250
        });
        stats.dowChart.forEach((entry) => {
            expect(Number.isNaN(entry.avgSessions)).toBe(false);
            expect(Number.isNaN(entry.avgViewers)).toBe(false);
        });
        const monday = stats.dowChart.find((d) => d.dayOfWeek === 1);
        expect(monday.avgViewers).toBe(80);
    });

    it('AnalyticsController.getUserStats devrait déléguer à this.analyticsRepo', async () => {
        mockDb.get.mockResolvedValue({ username: 'almeris', created_at: '2026-01-01', avatar: '' });
        mockDb.all.mockResolvedValueOnce([]).mockResolvedValueOnce([]);

        const controller = new AnalyticsController({ db: mockDb });
        const req = { params: { id: '42' } };
        const res = { json: jest.fn(), status: jest.fn().mockReturnThis() };

        await controller.getUserStats(req, res);

        expect(res.status).not.toHaveBeenCalled();
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
            user: expect.objectContaining({ username: 'almeris' })
        }));
    });
});
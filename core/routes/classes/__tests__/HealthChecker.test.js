const HealthChecker = require('../HealthChecker');

describe('HealthChecker - Supervision SQLite & Redis (/api/health)', () => {
    it('devrait retourner 200 et status ok lorsque SQLite et Redis répondent', async () => {
        const mockContext = {
            db: { get: jest.fn().mockResolvedValue({ ok: 1 }) },
            sessionManager: {
                redisClient: { isOpen: true, ping: jest.fn().mockResolvedValue('PONG') }
            }
        };

        const checker = new HealthChecker(mockContext);
        const result = await checker.check();

        expect(result.httpStatus).toBe(200);
        expect(result.body.status).toBe('ok');
        expect(result.body.checks).toEqual({ database: 'ok', redis: 'ok' });
        expect(typeof result.body.version).toBe('string');
    });

    it('devrait retourner 503 et status degraded si SQLite échoue', async () => {
        const mockContext = {
            db: { get: jest.fn().mockRejectedValue(new Error('SQLITE_IOERR')) },
            sessionManager: {
                redisClient: { isOpen: true, ping: jest.fn().mockResolvedValue('PONG') }
            }
        };

        const checker = new HealthChecker(mockContext);
        const result = await checker.check();

        expect(result.httpStatus).toBe(503);
        expect(result.body.status).toBe('degraded');
        expect(result.body.checks.database).toBe('error');
        expect(result.body.checks.redis).toBe('ok');
    });

    it('devrait retourner 503 et status degraded si Redis est déconnecté', async () => {
        const mockContext = {
            db: { get: jest.fn().mockResolvedValue({ ok: 1 }) },
            sessionManager: {
                redisClient: { isOpen: false, ping: jest.fn() }
            }
        };

        const checker = new HealthChecker(mockContext);
        const result = await checker.check();

        expect(result.httpStatus).toBe(503);
        expect(result.body.status).toBe('degraded');
        expect(result.body.checks.redis).toBe('disconnected');
    });
});
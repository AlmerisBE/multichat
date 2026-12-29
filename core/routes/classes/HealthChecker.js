const pkg = require('../../../package.json');

class HealthChecker {
    constructor(context) {
        this.context = context;
    }

    async check() {
        const checks = {
            database: 'unknown',
            redis: 'unknown'
        };
        let isHealthy = true;

        // 1. Sondage SQLite
        if (this.context?.db && typeof this.context.db.get === 'function') {
            try {
                const row = await this.context.db.get('SELECT 1 AS ok');
                checks.database = row && row.ok === 1 ? 'ok' : 'error';
                if (checks.database !== 'ok') isHealthy = false;
            } catch (_) {
                checks.database = 'error';
                isHealthy = false;
            }
        }

        // 2. Sondage Redis (Session Store)
        const redisClient = this.context?.sessionManager?.redisClient;
        if (redisClient && typeof redisClient.ping === 'function') {
            try {
                if (redisClient.isOpen === false) {
                    checks.redis = 'disconnected';
                    isHealthy = false;
                } else {
                    const pong = await redisClient.ping();
                    checks.redis = pong === 'PONG' ? 'ok' : 'error';
                    if (checks.redis !== 'ok') isHealthy = false;
                }
            } catch (_) {
                checks.redis = 'error';
                isHealthy = false;
            }
        }

        return {
            httpStatus: isHealthy ? 200 : 503,
            body: {
                status: isHealthy ? 'ok' : 'degraded',
                version: pkg.version,
                uptime: Math.floor(process.uptime()),
                timestamp: new Date().toISOString(),
                checks
            }
        };
    }
}

module.exports = HealthChecker;
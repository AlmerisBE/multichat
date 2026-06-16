const AnalyticsRepository = require('../../../plugins/analytics/classes/AnalyticsRepository');

class SessionsController {
    constructor(context) {
        this.context = context;
        this.analyticsRepo = new AnalyticsRepository(context.db);
    }

    async deleteSession(req, res) {
        try {
            await this.analyticsRepo.deleteStreamSession(req.params.id, req.session.userId);
            res.json({ success: true });
        } catch (e) { res.status(500).json({ error: e.message }); }
    }
}

module.exports = SessionsController;
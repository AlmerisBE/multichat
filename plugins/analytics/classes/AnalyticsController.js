const AnalyticsRepository = require('./AnalyticsRepository');

class AnalyticsController {
    constructor(context) {
        this.context = context;
        this.analyticsRepo = new AnalyticsRepository(context.db);
    }
    
    async getUserStats(req, res) {
        try {
            const data = await this.analyticsRepo.getUserDetailsStats(req.params.id);
            res.json(data);
        } catch (e) {
            res.status(500).json({ error: e.message });
        }
    }

    async getSessions(req, res) {
        try { res.json(await this.analyticsRepo.getStreamSessions(req.session.userId)); }
        catch (e) { res.status(500).json({ error: e.message }); }
    }

    async getSessionById(req, res) {
        try {
            const sessions = await this.analyticsRepo.getStreamSessions(req.session.userId, 100);
            if (!sessions.find(s => s.id == req.params.id)) return res.status(403).json({ error: "Accès refusé" });
            res.json(await this.analyticsRepo.getSessionMetrics(req.params.id));
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    async getSessionEvents(req, res) {
        try { res.json(await this.analyticsRepo.getSessionEvents(req.params.id, req.session.userId)); }
        catch (e) { res.status(500).json({ error: e.message }); }
    }

    async getGlobalStats(req, res) {
        try { res.json(await this.analyticsRepo.getGlobalSessionStats(req.session.userId)); }
        catch (e) { res.status(500).json({ error: e.message }); }
    }

    async getBots(req, res) {
        try { res.json(await this.analyticsRepo.getUserBots(req.session.userId)); }
        catch (e) { res.status(500).json({ error: e.message }); }
    }

    async updateBots(req, res) {
        try {
            const bots = Array.isArray(req.body.bots) ? req.body.bots.map(b => b.toLowerCase().trim()).filter(Boolean) : [];
            await this.analyticsRepo.updateUserBots(req.session.userId, bots);
            if (this.context.eventBus && typeof this.context.eventBus.emit === 'function') {
                this.context.eventBus.emit('ignoredBotsUpdated', { userId: req.session.userId, bots });
            }
            res.json({ success: true });
        } catch (e) { res.status(500).json({ error: e.message }); }
    }
}

module.exports = AnalyticsController;
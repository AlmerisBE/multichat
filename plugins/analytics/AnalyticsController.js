class AnalyticsController {
    constructor(context) {
        this.context = context;
        this.db = context.db;
    }

    async deleteSession(req, res) {
        try {
            await this.db.deleteStreamSession(req.params.id, req.session.userId);
            res.json({ success: true });
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    async getSessions(req, res) {
        try { res.json(await this.db.getStreamSessions(req.session.userId)); }
        catch (e) { res.status(500).json({ error: e.message }); }
    }

    async getSessionById(req, res) {
        try {
            const sessions = await this.db.getStreamSessions(req.session.userId, 100);
            if (!sessions.find(s => s.id == req.params.id)) return res.status(403).json({ error: "Accès refusé" });
            res.json(await this.db.getSessionMetrics(req.params.id));
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    async getSessionEvents(req, res) {
        try { res.json(await this.db.getSessionEvents(req.params.id, req.session.userId)); }
        catch (e) { res.status(500).json({ error: e.message }); }
    }

    async getGlobalStats(req, res) {
        try { res.json(await this.db.getGlobalSessionStats(req.session.userId)); }
        catch (e) { res.status(500).json({ error: e.message }); }
    }

    async getBots(req, res) {
        try { res.json(await this.db.getUserBots(req.session.userId)); }
        catch (e) { res.status(500).json({ error: e.message }); }
    }

    async updateBots(req, res) {
        try {
            const bots = Array.isArray(req.body.bots) ? req.body.bots.map(b => b.toLowerCase().trim()) : [];
            await this.db.updateUserBots(req.session.userId, bots);
            res.json({ success: true });
        } catch (e) { res.status(500).json({ error: e.message }); }
    }
}

module.exports = AnalyticsController;
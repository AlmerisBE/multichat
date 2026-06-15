class SessionsController {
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
}

module.exports = SessionsController;
const ScheduleRepository = require('./ScheduleRepository');

class ScheduleController {
    constructor(context) {
        this.context = context;
        this.scheduleRepo = new ScheduleRepository(context.db);
    }

    async getSchedules(req, res) {
        try { res.json(await this.scheduleRepo.getSchedules(req.session.userId)); }
        catch (e) { res.status(500).json({ error: e.message }); }
    }

    async createSchedule(req, res) {
        try {
            // ⚡ Ajout de title et description
            const { start_time, duration_minutes, game_name, platforms, title, description } = req.body;
            if (!start_time || !game_name) return res.status(400).json({ error: "Champs requis manquants." });

            const id = await this.scheduleRepo.createSchedule(req.session.userId, start_time, duration_minutes, game_name, platforms || [], title, description);
            res.json({ success: true, id });
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    async createSchedule(req, res) {
        try {
            // ⚡ Ajout de title et description
            const { start_time, duration_minutes, game_name, platforms, title, description } = req.body;
            if (!start_time || !game_name) return res.status(400).json({ error: "Champs requis manquants." });

            const id = await this.scheduleRepo.createSchedule(req.session.userId, start_time, duration_minutes, game_name, platforms || [], title, description);
            res.json({ success: true, id });
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    async deleteSchedule(req, res) {
        try {
            await this.scheduleRepo.deleteSchedule(req.session.userId, req.params.id);
            res.json({ success: true });
        } catch (e) { res.status(500).json({ error: e.message }); }
    }
}
module.exports = ScheduleController;
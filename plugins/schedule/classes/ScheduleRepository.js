class ScheduleRepository {
    constructor(dbManager) {
        this.db = dbManager;
    }

    async createSchedule(userId, startTime, duration, gameName, episode, difficulty, objective, platforms, title, description) {
        const query = `INSERT INTO stream_schedule (user_id, start_time, duration_minutes, game_name, episode, difficulty, objective, platforms, title, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
        const result = await this.db.run(query, [userId, startTime, duration, gameName, episode || '', difficulty || '', objective || '', JSON.stringify(platforms), title || '', description || '']);
        return result.lastID;
    }

    async getSchedules(userId) {
        // ⚡ NOUVEAU : On cherche la première session dont le début chevauche le créneau prévu (-30 min à la fin du live)
        const query = `
            SELECT s.*, 
                (SELECT id FROM stream_sessions ss 
                 WHERE ss.user_id = s.user_id 
                 AND ss.start_time >= datetime(s.start_time, '-30 minutes') 
                 AND ss.start_time <= datetime(s.start_time, '+' || s.duration_minutes || ' minutes')
                 ORDER BY ss.start_time ASC LIMIT 1) as linked_session_id
            FROM stream_schedule s 
            WHERE s.user_id = ? 
            ORDER BY s.start_time ASC
        `;
        const rows = await this.db.all(query, [userId]);
        return rows.map(r => {
            try { r.platforms = JSON.parse(r.platforms); } catch (e) { r.platforms = []; }
            return r;
        });
    }

    async getNextSchedule(userId) {
        const query = `
            SELECT * FROM stream_schedule 
            WHERE user_id = ? 
            AND datetime(start_time, '+' || duration_minutes || ' minutes') > datetime('now') 
            ORDER BY start_time ASC 
            LIMIT 1
        `;
        return await this.db.get(query, [userId]);
    }

    async updateSchedule(userId, scheduleId, startTime, duration, gameName, episode, difficulty, objective, platforms, title, description) {
        const query = `UPDATE stream_schedule SET start_time = ?, duration_minutes = ?, game_name = ?, episode = ?, difficulty = ?, objective = ?, platforms = ?, title = ?, description = ? WHERE id = ? AND user_id = ?`;
        await this.db.run(query, [startTime, duration, gameName, episode || '', difficulty || '', objective || '', JSON.stringify(platforms), title || '', description || '', scheduleId, userId]);
        return true;
    }

    async deleteSchedule(userId, scheduleId) {
        await this.db.run(`DELETE FROM stream_schedule WHERE id = ? AND user_id = ?`, [scheduleId, userId]);
        return true;
    }
}
module.exports = ScheduleRepository;
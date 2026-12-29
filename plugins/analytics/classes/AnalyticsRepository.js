class AnalyticsRepository {
    constructor(dbManager) {
        this.db = dbManager;
    }

    async startStreamSession(userId) {
        const query = `INSERT INTO stream_sessions (user_id) VALUES (?)`;
        const result = await this.db.run(query, [userId]);
        return result.lastID;
    }

    async endStreamSession(sessionId) {
        const query = `UPDATE stream_sessions SET end_time = CURRENT_TIMESTAMP WHERE id = ?`;
        await this.db.run(query, [sessionId]);
        return true;
    }

    async logStreamMetric(sessionId, platform, gameName, trueViewers, activeChatters, messagesCount, mediaPlayedCount, ignoredChatters = 0, ignoredMessages = 0) {
        const query = `
            INSERT INTO stream_metrics_log
            (session_id, platform, game_name, true_viewer_count, active_chatters_count, messages_count, media_played_count, ignored_chatters_count, ignored_messages_count)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `;
        await this.db.run(query, [sessionId, platform, gameName, trueViewers, activeChatters, messagesCount, mediaPlayedCount, ignoredChatters, ignoredMessages]);
        return true;
    }

    async getStreamSessions(userId, limit = 20) {
        const query = `
            SELECT s.*,
            (SELECT GROUP_CONCAT(game, ' / ') FROM (SELECT DISTINCT game_name as game FROM stream_metrics_log WHERE session_id = s.id AND game_name IS NOT NULL)) as games
            FROM stream_sessions s
            WHERE s.user_id = ? ORDER BY s.start_time DESC LIMIT ?
        `;
        return await this.db.all(query, [userId, limit]);
    }

    async getSessionMetrics(sessionId) {
        const query = `SELECT * FROM stream_metrics_log WHERE session_id = ? ORDER BY timestamp ASC`;
        return await this.db.all(query, [sessionId]);
    }

    async getSessionEvents(sessionId, userId) {
        const session = await this.db.get(`SELECT start_time, end_time FROM stream_sessions WHERE id = ? AND user_id = ?`, [sessionId, userId]);
        if (!session) return [];

        const start = new Date(session.start_time).getTime();
        const end = session.end_time ? new Date(session.end_time).getTime() : Date.now();

        const query = `SELECT * FROM stream_events WHERE user_id = ? AND timestamp >= ? AND timestamp <= ? ORDER BY timestamp ASC`;
        return await this.db.all(query, [userId, start, end]);
    }

    async getGlobalSessionStats(userId) {
        const query = `
            SELECT
                s.id,
                s.start_time,
                s.end_time,
                (SELECT GROUP_CONCAT(game, ' / ') FROM (SELECT DISTINCT game_name as game FROM stream_metrics_log WHERE session_id = s.id AND game_name IS NOT NULL)) as games,
                (SELECT GROUP_CONCAT(plat, ', ') FROM (SELECT DISTINCT platform as plat FROM stream_metrics_log WHERE session_id = s.id AND platform IS NOT NULL)) as platforms,
                MAX(m.true_viewer_count) as max_viewers,
                SUM(m.messages_count) as total_messages,
                AVG(m.active_chatters_count) as avg_chatters
            FROM stream_sessions s
            LEFT JOIN stream_metrics_log m ON m.session_id = s.id
            WHERE s.user_id = ?
            GROUP BY s.id
            ORDER BY s.start_time DESC
        `;
        return await this.db.all(query, [userId]);
    }

    async deleteStreamSession(sessionId, userId) {
        await this.db.run(`DELETE FROM stream_sessions WHERE id = ? AND user_id = ?`, [sessionId, userId]);
        return true;
    }

    async getUserBots(userId) {
        const row = await this.db.get(`SELECT ignored_bots FROM users WHERE id = ?`, [userId]);
        try { return JSON.parse(row?.ignored_bots || '[]'); } catch (e) { return []; }
    }

    async updateUserBots(userId, botsArray) {
        await this.db.run(`UPDATE users SET ignored_bots = ? WHERE id = ?`, [JSON.stringify(botsArray), userId]);
        return true;
    }

    // ⚡ MÉTHODE TRANSFÉRÉE (Principe SRP respecté)
    async getUserDetailsStats(targetUserId) {
        const user = await this.db.get(`SELECT username, created_at, avatar FROM users WHERE id = ?`, [targetUserId]);
        if (!user) throw new Error("Utilisateur introuvable");

        const platforms = await this.db.all(`SELECT platform FROM oauth_tokens WHERE user_id = ? AND is_enabled = 1`, [targetUserId]);

        // On récupère toutes les sessions de l'année avec leurs métriques agrégées
        const query = `
            SELECT
                s.id, 
                s.start_time, 
                s.end_time,
                AVG(m.true_viewer_count) as avg_viewers,
                SUM(m.messages_count) as total_messages,
                SUM(m.media_played_count) as total_media,
                (SELECT game_name FROM stream_metrics_log WHERE session_id = s.id AND game_name IS NOT NULL GROUP BY game_name ORDER BY COUNT(*) DESC LIMIT 1) as game_name
            FROM stream_sessions s
            LEFT JOIN stream_metrics_log m ON m.session_id = s.id
            WHERE s.user_id = ? AND s.start_time >= datetime('now', '-365 days')
            GROUP BY s.id
            ORDER BY s.start_time ASC
        `;
        const rawSessions = await this.db.all(query, [targetUserId]);

        let totalMedia = 0, sumViewers = 0, sumMessages = 0;
        const dailyMap = {};
        const gamesMap = {};
        // Initialisation des 7 jours de la semaine
        const dowMap = {
            0: { sumViewers: 0, sessions: 0 },
            1: { sumViewers: 0, sessions: 0 },
            2: { sumViewers: 0, sessions: 0 },
            3: { sumViewers: 0, sessions: 0 },
            4: { sumViewers: 0, sessions: 0 },
            5: { sumViewers: 0, sessions: 0 },
            6: { sumViewers: 0, sessions: 0 }
        };

        rawSessions.forEach(s => {
            // Calcul de la durée en minutes (si le stream a planté et n'a pas de fin, on compte 1h par défaut)
            const start = new Date(s.start_time);
            const end = s.end_time ? new Date(s.end_time) : new Date(start.getTime() + 60 * 60 * 1000);
            const durMin = Math.max(0, (end - start) / 60000);

            const v = s.avg_viewers || 0;
            const m = s.total_messages || 0;
            const med = s.total_media || 0;
            const game = s.game_name || 'Just Chatting';
            const dateStr = start.toISOString().split('T')[0];
            const dow = start.getDay(); // 0 = Dimanche, 1 = Lundi...

            totalMedia += med;
            sumViewers += v;
            sumMessages += m;

            // 1. Agrégation Quotidienne
            if (!dailyMap[dateStr]) dailyMap[dateStr] = { viewers: [], duration: 0 };
            dailyMap[dateStr].viewers.push(v);
            dailyMap[dateStr].duration += durMin;

            // 2. Agrégation par Jeu
            if (!gamesMap[game]) gamesMap[game] = { sessions: 0, sumViewers: 0, duration: 0 };
            gamesMap[game].sessions += 1;
            gamesMap[game].sumViewers += v;
            gamesMap[game].duration += durMin;

            // 3. Agrégation par Jour de la semaine
            dowMap[dow].sumViewers += v;
            dowMap[dow].sessions += 1;
        });

        // Génération des objets finaux pour le front-end
        const kpis = {
            totalSessions: rawSessions.length,
            totalMedia,
            avgViewers: rawSessions.length ? Math.round(sumViewers / rawSessions.length) : 0,
            avgMessages: rawSessions.length ? Math.round(sumMessages / rawSessions.length) : 0
        };

        const dailyChart = Object.keys(dailyMap).sort().map(d => ({
            date: d,
            avgViewers: Math.round(dailyMap[d].viewers.reduce((a, b) => a + b, 0) / dailyMap[d].viewers.length),
            durationHours: +(dailyMap[d].duration / 60).toFixed(1)
        }));

        const gamesList = Object.keys(gamesMap).map(g => ({
            name: g,
            sessions: gamesMap[g].sessions,
            avgViewers: Math.round(gamesMap[g].sumViewers / gamesMap[g].sessions),
            durationHours: +(gamesMap[g].duration / 60).toFixed(1)
        })).sort((a, b) => b.durationHours - a.durationHours); // Tri par durée de jeu

        // On réordonne de Lundi (1) à Dimanche (0)
        const dowChart = [1, 2, 3, 4, 5, 6, 0].map(d => {
            const data = dowMap[d];
            return {
                dayOfWeek: d,
                avgSessions: +(data.sessions / 52).toFixed(2), // Moyenne de streams ce jour là sur l'année
                avgViewers: data.sessions ? Math.round(data.sumViewers / data.sessions) : 0
            };
        });

        return { user, platforms: platforms.map(p => p.platform), kpis, dailyChart, gamesList, dowChart };
    }
}
module.exports = AnalyticsRepository;
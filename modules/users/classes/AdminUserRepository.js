class AdminUserRepository {
    constructor(dbManager) {
        this.db = dbManager;
    }

    async getUsersListForAdmin() {
        const query = `
            SELECT u.id, u.username, u.email, u.phone, u.is_banned, u.is_verified, u.created_at, u.role_id, r.name as role_name 
            FROM users u
            JOIN roles r ON u.role_id = r.id
            ORDER BY u.created_at DESC
        `;
        const rows = await this.db.all(query);

        return rows.map(user => {
            if (user.email) {
                const [name, domain] = user.email.split('@');
                user.email = name.length > 2 ? `${name.substring(0, 2)}***@${domain}` : `***@${domain}`;
            }
            if (user.phone) {
                user.phone = user.phone.length > 4 ? `${user.phone.substring(0, 4)} *** *** ${user.phone.slice(-2)}` : '***';
            }
            return user;
        });
    }

    async getRolesList() {
        return await this.db.all(`SELECT id, name FROM roles ORDER BY id ASC`);
    }

    async updateUserRole(targetUserId, roleId) {
        if (targetUserId === 1 || targetUserId === '1') throw new Error("Impossible de modifier le rôle du Super-Administrateur fondateur.");
        if (roleId === 1 || roleId === '1') throw new Error("Le rôle Super-Administrateur est unique et ne peut pas être attribué.");

        await this.db.run(`UPDATE users SET role_id = ? WHERE id = ?`, [roleId, targetUserId]);
        return true;
    }

    async verifyUserManually(targetUserId) {
        await this.db.run(`UPDATE users SET is_verified = 1 WHERE id = ?`, [targetUserId]);
        return true;
    }

    async deleteUser(targetUserId) {
        if (targetUserId === 1 || targetUserId === '1') throw new Error("Impossible de supprimer le Super-Administrateur système.");
        await this.db.run(`DELETE FROM users WHERE id = ?`, [targetUserId]);
        return true;
    }

    async toggleUserBan(targetUserId, banStatus) {
        if (targetUserId === 1 || targetUserId === '1') throw new Error("Impossible de bannir le Super-Administrateur système.");
        await this.db.run(`UPDATE users SET is_banned = ? WHERE id = ?`, [banStatus ? 1 : 0, targetUserId]);
        return true;
    }

    // ⚡ RÉVISION : Extraction et agrégation mathématique croisée des statistiques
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
        const dowMap = { 0: { v: 0, s: 0 }, 1: { v: 0, s: 0 }, 2: { v: 0, s: 0 }, 3: { v: 0, s: 0 }, 4: { v: 0, s: 0 }, 5: { v: 0, s: 0 }, 6: { v: 0, s: 0 } };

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
module.exports = AdminUserRepository;
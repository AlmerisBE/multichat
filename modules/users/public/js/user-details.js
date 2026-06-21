document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady;

    const userId = window.location.pathname.split('/').pop();
    const dowNames = { 1: 'Lundi', 2: 'Mardi', 3: 'Mercredi', 4: 'Jeudi', 5: 'Vendredi', 6: 'Samedi', 0: 'Dimanche' };

    try {
        const res = await fetch(`/api/users/${userId}/stats`);
        if (!res.ok) throw new Error("Impossible de charger les statistiques.");
        const data = await res.json();

        // --- EN-TÊTE ET BADGES ---
        document.getElementById('header-title').textContent = `@${data.user.username} (Créé le ${appCore.time.formatDate(data.user.created_at)})`;
        const badgesContainer = document.getElementById('platforms-badges');
        data.platforms.forEach(plat => {
            const config = appCore.platforms[plat];
            if (config) badgesContainer.innerHTML += `<span class="platform-badge ${plat}" style="background: ${config.color}"><i class="bi ${config.icon}"></i> ${config.displayName}</span>`;
        });

        // --- 1. KPIs ---
        document.getElementById('kpi-sessions').textContent = data.kpis.totalSessions;
        document.getElementById('kpi-media').textContent = data.kpis.totalMedia;
        document.getElementById('kpi-viewers').textContent = data.kpis.avgViewers;
        document.getElementById('kpi-messages').textContent = data.kpis.avgMessages;

        // --- 2. GRAPHE QUOTIDIEN (Ligne: Spectateurs | Barre: Durée) ---
        new Chart(document.getElementById('chart-daily').getContext('2d'), {
            data: {
                labels: data.dailyChart.map(d => appCore.time.formatDate(d.date)),
                datasets: [
                    {
                        type: 'line',
                        label: 'Spectateurs moyens',
                        data: data.dailyChart.map(d => d.avgViewers),
                        borderColor: '#00ffcc',
                        backgroundColor: 'rgba(0, 255, 204, 0.1)',
                        fill: true, tension: 0.3, yAxisID: 'yViewers', order: 1
                    },
                    {
                        type: 'bar',
                        label: 'Durée (Heures)',
                        data: data.dailyChart.map(d => d.durationHours),
                        backgroundColor: 'rgba(154, 34, 184, 0.6)',
                        borderRadius: 4, yAxisID: 'yDuration', order: 2
                    }
                ]
            },
            options: {
                responsive: true, maintainAspectRatio: false,
                scales: {
                    x: { ticks: { color: 'rgba(255,255,255,0.6)' }, grid: { display: false } },
                    yViewers: { type: 'linear', position: 'left', title: { display: true, text: 'Spectateurs', color: '#00ffcc' }, ticks: { color: '#00ffcc' }, grid: { color: 'rgba(255,255,255,0.1)' } },
                    yDuration: { type: 'linear', position: 'right', title: { display: true, text: 'Durée (h)', color: '#9a22b8' }, ticks: { color: '#9a22b8' }, grid: { display: false }, min: 0 }
                },
                plugins: { legend: { labels: { color: '#fff', font: { family: 'Exo' } } } }
            }
        });

        // --- 3. TABLEAU DES JEUX ---
        const tbody = document.getElementById('games-tbody');
        data.gamesList.forEach(g => {
            tbody.innerHTML += `
                <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);">
                    <td style="padding: 10px; color: #fff; font-weight: bold;">${g.name}</td>
                    <td style="padding: 10px; text-align: center;">${g.sessions}</td>
                    <td style="padding: 10px; text-align: center; color: #9a22b8;">${g.durationHours}h</td>
                    <td style="padding: 10px; text-align: center; color: #00ffcc;">${g.avgViewers}</td>
                </tr>
            `;
        });

        // --- 4. GRAPHE JOUR DE LA SEMAINE (Ligne: Spectateurs | Barre: Volume de sessions) ---
        new Chart(document.getElementById('chart-dow').getContext('2d'), {
            data: {
                labels: data.dowChart.map(d => dowNames[d.dayOfWeek]),
                datasets: [
                    {
                        type: 'line',
                        label: 'Spectateurs moyens',
                        data: data.dowChart.map(d => d.avgViewers),
                        borderColor: '#ffd700',
                        backgroundColor: 'rgba(255, 215, 0, 0.1)',
                        tension: 0.3, yAxisID: 'yViewers', order: 1
                    },
                    {
                        type: 'bar',
                        label: 'Moy. Sessions / Semaine',
                        data: data.dowChart.map(d => d.avgSessions),
                        backgroundColor: 'rgba(230, 33, 23, 0.6)',
                        borderRadius: 4, yAxisID: 'ySessions', order: 2
                    }
                ]
            },
            options: {
                responsive: true, maintainAspectRatio: false,
                scales: {
                    x: { ticks: { color: 'rgba(255,255,255,0.6)' }, grid: { display: false } },
                    yViewers: { type: 'linear', position: 'left', ticks: { color: '#ffd700' }, grid: { color: 'rgba(255,255,255,0.1)' } },
                    ySessions: { type: 'linear', position: 'right', ticks: { color: '#e62117' }, grid: { display: false }, min: 0 }
                },
                plugins: { legend: { labels: { color: '#fff', font: { family: 'Exo' } } } }
            }
        });

    } catch (e) {
        appCore.showToast(e.message, true);
    }
});
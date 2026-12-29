document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady;
    const t = appCore.i18n.t.bind(appCore.i18n);

    const userId = window.location.pathname.split('/').pop();

    // On utilise l'i18n existant d'Analytics pour les jours de la semaine (ou on fallback)
    const daysArray = t('analytics.axis_days');
    const daysList = Array.isArray(daysArray) ? [''].concat(daysArray) : ['', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
    // Correspondance avec getDay() (0 = Dimanche, 1 = Lundi, etc.)
    const dowNames = { 1: daysList[1], 2: daysList[2], 3: daysList[3], 4: daysList[4], 5: daysList[5], 6: daysList[6], 0: daysList[7] };

    try {
        const res = await fetch(`/api/users/${userId}/stats`);
        
        if (res.status === 404) {
            document.querySelector('.kpi-grid').style.display = 'none';
            const hubGrids = document.querySelectorAll('.hub-grid');
            hubGrids.forEach(grid => grid.style.display = 'none'); // Masque les graphiques
            
            // Affiche un message propre
            const wrapper = document.querySelector('.content-wrapper');
            const fallbackDiv = document.createElement('div');
            fallbackDiv.className = 'hub-card';
            fallbackDiv.style.cssText = 'text-align: center; padding: 50px; margin-top: 20px; color: var(--text-muted);';
            fallbackDiv.innerHTML = `
                <i class="bi bi-plugin" style="font-size: 3rem; margin-bottom: 15px; display: block; color: var(--almeris-bright);"></i>
                Les statistiques avancées sont indisponibles, car le module optionnel "Analytics" est désactivé sur cette instance.
            `;
            wrapper.appendChild(fallbackDiv);
            return; // On stoppe l'exécution ici
        }

        if (!res.ok) throw new Error(t('global.error'));
        const data = await res.json();

        // --- EN-TÊTE ET BADGES ---
        document.getElementById('header-title').textContent = `@${data.user.username} (${t('users.created_on')} ${appCore.time.formatDate(data.user.created_at)})`;
        const badgesContainer = document.getElementById('platforms-badges');
        data.platforms.forEach(plat => {
            const config = appCore.platforms[plat];
            if (config) badgesContainer.innerHTML += `<span class="platform-badge ${plat}" style="background: ${config.color}"><i class="bi ${config.icon}"></i> ${config.displayName}</span>`;
        });
        if (data.platforms.length === 0) badgesContainer.innerHTML = `<span style="color: gray; font-style: italic; font-size: 0.85rem;">${t('users.no_linked_account')}</span>`;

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
                        label: t('users.chart_avg_viewers'),
                        data: data.dailyChart.map(d => d.avgViewers),
                        borderColor: '#00ffcc',
                        backgroundColor: 'rgba(0, 255, 204, 0.1)',
                        fill: true, tension: 0.3, yAxisID: 'yViewers', order: 1
                    },
                    {
                        type: 'bar',
                        label: t('users.chart_duration_hours'),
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
                    yViewers: { type: 'linear', position: 'left', title: { display: true, text: t('users.chart_viewers'), color: '#00ffcc' }, ticks: { color: '#00ffcc' }, grid: { color: 'rgba(255,255,255,0.1)' } },
                    yDuration: { type: 'linear', position: 'right', title: { display: true, text: t('users.chart_duration_h'), color: '#9a22b8' }, ticks: { color: '#9a22b8' }, grid: { display: false }, min: 0 }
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
                        label: t('users.chart_avg_viewers'),
                        data: data.dowChart.map(d => d.avgViewers),
                        borderColor: '#ffd700',
                        backgroundColor: 'rgba(255, 215, 0, 0.1)',
                        tension: 0.3, yAxisID: 'yViewers', order: 1
                    },
                    {
                        type: 'bar',
                        label: t('users.chart_avg_sessions_week'),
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
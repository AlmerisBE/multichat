document.addEventListener('DOMContentLoaded', async () => {
    // Initialise Focal AppCore (Traduction, WebSockets, Barre de Navigation)
    await appCore.isReady;
});document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady; 

    const selector = document.getElementById('session-selector');
    let chartInstance = null;

    async function loadSessions() {
        try {
            const res = await fetch('/api/analytics/sessions');
            const sessions = await res.json();
            
            selector.innerHTML = '';
            if (sessions.length === 0) {
                selector.innerHTML = `<option value="">${appCore.i18n.t('analytics.empty_sessions')}</option>`;
                selector.disabled = true;
                return;
            }

            sessions.forEach(s => {
                const startObj = appCore.time.parse(s.start_time);
                const capitalizedWeekday = appCore.time.formatDayName(s.start_time);
                const dateStr = appCore.time.formatDate(s.start_time);
                const startTimeStr = appCore.time.formatTime(s.start_time);
                let timingInfo = `${startTimeStr}${appCore.i18n.t('analytics.timing_live')}`;

                if (s.end_time) {
                    const endObj = appCore.time.parse(s.end_time);
                    const endTimeStr = appCore.time.formatTime(s.end_time);
                    const diffMs = Math.max(0, endObj - startObj);
                    const h = Math.floor((diffMs / 60000) / 60);
                    const m = Math.floor(diffMs / 60000) % 60;
                    const durationStr = h > 0 ? `${h}h${m > 0 ? m.toString().padStart(2, '0') : '00'}` : `${m}min`;
                    timingInfo = `${startTimeStr} - ${endTimeStr} (${durationStr})`;
                }

                const games = s.games ? ` [${s.games}]` : '';
                const option = document.createElement('option');
                option.value = s.id;
                option.textContent = `${capitalizedWeekday} ${dateStr} : ${timingInfo}${games}`;
                selector.appendChild(option);
            });

            loadSessionData(sessions[0].id);
        } catch (e) { console.error("Erreur de chargement des sessions", e); }
    }

    async function loadSessionData(sessionId) {
        try {
            // ⚡ Double appel asynchrone : Métriques d'audience + Événements réels
            const [metricsRes, eventsRes] = await Promise.all([
                fetch(`/api/analytics/sessions/${sessionId}`),
                fetch(`/api/analytics/sessions/${sessionId}/events`)
            ]);
            
            const metrics = await metricsRes.json();
            const events = await eventsRes.json();
            
            renderConversionDashboard(metrics, events);
        } catch (e) { console.error("Erreur de chargement de la conversion", e); }
    }

    function renderConversionDashboard(metrics, events) {
        if (!metrics || metrics.length === 0) return;

        // 1. Agrégation par intervalles de 5 minutes
        const aggregated = {};
        const gameRevenueMap = {}; // Pour identifier le jeu le plus rentable
        let totalRevenueEvents = 0;
        let sumConversion = 0;
        let conversionCount = 0;

        // Préparation du dictionnaire de temps
        metrics.forEach(m => {
            const t = new Date(m.timestamp).getTime();
            const roundedTime = Math.round(t / 300000) * 300000;
            if (!aggregated[roundedTime]) {
                aggregated[roundedTime] = { viewers: 0, chatters: 0, revenueEvents: 0, game: m.game_name };
            }
            aggregated[roundedTime].viewers += m.true_viewer_count;
            aggregated[roundedTime].chatters += m.active_chatters_count;
            if (m.game_name) aggregated[roundedTime].game = m.game_name;
        });

        // 2. Fusion des événements monétisés dans les bonnes fenêtres temporelles
        events.forEach(ev => {
            // On ne garde que l'argent ou les subs
            if (['sub', 'sub_gift', 'cheer', 'superchat'].includes(ev.type)) {
                totalRevenueEvents++;
                const t = parseInt(ev.timestamp);
                const roundedTime = Math.round(t / 300000) * 300000;
                
                if (aggregated[roundedTime]) {
                    aggregated[roundedTime].revenueEvents += 1;
                    
                    // On attribue l'événement au jeu en cours à ce moment
                    const gamePlaying = aggregated[roundedTime].game || 'Just Chatting';
                    gameRevenueMap[gamePlaying] = (gameRevenueMap[gamePlaying] || 0) + 1;
                }
            }
        });

        // 3. Calcul du ROI par jeu
        let bestGame = '-';
        let bestGameEvents = -1;
        for (const [game, count] of Object.entries(gameRevenueMap)) {
            if (count > bestGameEvents) {
                bestGameEvents = count;
                bestGame = game;
            }
        }

        const sortedTimes = Object.keys(aggregated).sort((a, b) => a - b);
        const startTime = parseInt(sortedTimes[0]);

        // 4. Construction des jeux de données pour Chart.js
        const labels = [];
        const viewersData = [];
        const conversionData = [];
        const revenueData = [];

        sortedTimes.forEach(timeStr => {
            const minutesElapsed = Math.floor((parseInt(timeStr) - startTime) / 60000);
            labels.push(`T+${minutesElapsed}m`);

            const v = aggregated[timeStr].viewers;
            const c = aggregated[timeStr].chatters;
            const rEvents = aggregated[timeStr].revenueEvents;

            const convRate = v > 0 ? (c / v) * 100 : 0;
            if (v > 0) {
                sumConversion += convRate;
                conversionCount++;
            }

            viewersData.push(v);
            conversionData.push(convRate.toFixed(1));
            revenueData.push(rEvents);
        });

        // 5. Mise à jour des KPI HTML
        const avgConversion = conversionCount > 0 ? (sumConversion / conversionCount) : 0;
        document.getElementById('kpi-avg-conversion').textContent = `${avgConversion.toFixed(1)}%`;
        document.getElementById('kpi-revenue-events').textContent = totalRevenueEvents;
        document.getElementById('kpi-best-game').textContent = bestGameEvents > 0 ? bestGame : 'Aucun';

        // 6. Rendu du graphique à axes multiples
        const ctx = document.getElementById('conversionChart').getContext('2d');
        if (chartInstance) chartInstance.destroy();

        chartInstance = new Chart(ctx, {
            type: 'line', // Type de base, écrasé localement par les datasets
            data: {
                labels: labels,
                datasets: [
                    {
                        type: 'bar',
                        label: appCore.i18n.t('analytics.chart_revenue'),
                        data: revenueData,
                        backgroundColor: '#ffd700',
                        yAxisID: 'yRevenue',
                        borderRadius: 4,
                        barPercentage: 0.5
                    },
                    {
                        type: 'line',
                        label: appCore.i18n.t('analytics.chart_conversion_rate'),
                        data: conversionData,
                        borderColor: '#00ffcc',
                        backgroundColor: 'rgba(0, 255, 204, 0.1)',
                        fill: true,
                        yAxisID: 'yConversion',
                        tension: 0.4
                    },
                    {
                        type: 'line',
                        label: appCore.i18n.t('analytics.chart_viewers'),
                        data: viewersData,
                        borderColor: 'rgba(255, 255, 255, 0.3)',
                        borderDash: [5, 5],
                        yAxisID: 'yViewers',
                        tension: 0.3,
                        pointRadius: 0
                    }
                ]
            },
            options: {
                responsive: true, maintainAspectRatio: false,
                plugins: { legend: { labels: { color: '#ffffff', font: { family: 'Exo' } } } },
                scales: {
                    x: { ticks: { color: 'rgba(255,255,255,0.6)' }, grid: { display: false } },
                    yViewers: {
                        type: 'linear',
                        display: true,
                        position: 'left',
                        title: { display: true, text: appCore.i18n.t('analytics.chart_viewers'), color: 'rgba(255,255,255,0.4)' },
                        ticks: { color: 'rgba(255,255,255,0.4)' },
                        grid: { color: 'rgba(255,255,255,0.05)' }
                    },
                    yConversion: {
                        type: 'linear',
                        display: true,
                        position: 'right',
                        title: { display: true, text: appCore.i18n.t('analytics.chart_conversion_rate'), color: '#00ffcc' },
                        min: 0,
                        max: 100,
                        ticks: { color: '#00ffcc', callback: val => val + '%' },
                        grid: { display: false }
                    },
                    yRevenue: {
                        type: 'linear',
                        display: false, // On masque cet axe pour ne pas surcharger la vue, mais il gère l'échelle des barres
                        min: 0,
                        suggestedMax: 10 // Donne de la place aux barres pour ne pas écraser les courbes
                    }
                }
            }
        });
    }

    selector.addEventListener('change', (e) => { if (e.target.value) loadSessionData(e.target.value); });
    loadSessions();
});
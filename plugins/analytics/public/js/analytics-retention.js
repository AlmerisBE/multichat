document.addEventListener('DOMContentLoaded', async () => {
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
            const res = await fetch(`/api/analytics/sessions/${sessionId}`);
            const metrics = await res.json();
            renderRetentionDashboard(metrics);
        } catch (e) { console.error("Erreur de chargement des métriques", e); }
    }

    function renderRetentionDashboard(metrics) {
        if (!metrics || metrics.length === 0) return;

        // 1. Agréger les spectateurs ET les jeux dominants par fenêtre de 5 min
        const aggregated = {};
        metrics.forEach(m => {
            const t = new Date(m.timestamp).getTime();
            const roundedTime = Math.round(t / 300000) * 300000;
            
            if (!aggregated[roundedTime]) aggregated[roundedTime] = { viewers: 0, games: {} };
            aggregated[roundedTime].viewers += m.true_viewer_count;
            
            if (m.game_name) {
                aggregated[roundedTime].games[m.game_name] = (aggregated[roundedTime].games[m.game_name] || 0) + 1;
            }
        });

        const sortedTimes = Object.keys(aggregated).sort((a, b) => a - b);
        if (sortedTimes.length === 0) return;
        const startTime = parseInt(sortedTimes[0]);

        // 2. Extraire la courbe brute et les changements de jeu
        const rawDataPoints = [];
        const gameTransitions = [];
        let peakViewers = 0;
        let peakMinutes = 0;
        let lastGame = null;

        sortedTimes.forEach(timeStr => {
            const minutesElapsed = Math.floor((parseInt(timeStr) - startTime) / 60000);
            const viewers = aggregated[timeStr].viewers;

            if (viewers > peakViewers) {
                peakViewers = viewers;
                peakMinutes = minutesElapsed;
            }

            // Détermination du jeu dominant de cet intervalle
            let dominantGame = null;
            let maxGameOccurrences = 0;
            for (const [game, count] of Object.entries(aggregated[timeStr].games)) {
                if (count > maxGameOccurrences) {
                    maxGameOccurrences = count;
                    dominantGame = game;
                }
            }

            // Détection de transition (Churn Tracking)
            if (dominantGame && dominantGame !== lastGame && lastGame !== null) {
                gameTransitions.push({ x: minutesElapsed, gameName: dominantGame });
            }
            if (dominantGame) lastGame = dominantGame;

            rawDataPoints.push({ x: minutesElapsed, y: viewers });
        });

        if (peakViewers === 0) peakViewers = 1; // Évite la division par zéro

        // 3. Application du Lissage Exponentiel (EMA)
        const alpha = 0.3; // Facteur de lissage (30% nouveau, 70% historique)
        let currentEma = rawDataPoints[0].y;
        
        const emaDataPoints = rawDataPoints.map((dp, index) => {
            if (index === 0) return { x: dp.x, y: (dp.y / peakViewers) * 100 };
            currentEma = (alpha * dp.y) + ((1 - alpha) * currentEma);
            return { x: dp.x, y: (currentEma / peakViewers) * 100 };
        });

        // 4. Calcul des KPI sur la courbe lissée (plus fiable)
        const totalEmaSum = emaDataPoints.reduce((sum, dp) => sum + dp.y, 0);
        const avgRetention = Math.round(totalEmaSum / emaDataPoints.length);
        const finalChurn = Math.round(100 - emaDataPoints[emaDataPoints.length - 1].y);

        document.getElementById('kpi-avg-retention').textContent = `${avgRetention}%`;
        document.getElementById('kpi-final-churn').textContent = `${finalChurn}%`;
        document.getElementById('kpi-time-to-peak').textContent = `T+${peakMinutes} min`;

        // 5. Normaliser les données de transitions pour Chart.js (Scatter Dataset)
        const transitionData = gameTransitions.map(gt => {
            // On place le point exactement sur la courbe EMA
            const pointOnCurve = emaDataPoints.find(dp => dp.x === gt.x);
            return { x: gt.x, y: pointOnCurve ? pointOnCurve.y : 50, gameName: gt.gameName };
        });

        // 6. Rendu du graphique
        const labels = rawDataPoints.map(dp => `T+${dp.x}m`);
        const rawCurve = rawDataPoints.map(dp => ((dp.y / peakViewers) * 100).toFixed(1));
        const smoothCurve = emaDataPoints.map(dp => dp.y.toFixed(1));

        const ctx = document.getElementById('retentionChart').getContext('2d');
        if (chartInstance) chartInstance.destroy();

        chartInstance = new Chart(ctx, {
            type: 'line',
            data: {
                labels: labels,
                datasets: [
                    {
                        type: 'scatter',
                        label: 'Changement de Jeu',
                        data: transitionData,
                        backgroundColor: '#ff007f',
                        borderColor: '#ffffff',
                        borderWidth: 2,
                        pointRadius: 8,
                        pointHoverRadius: 10,
                        zIndex: 10
                    },
                    {
                        type: 'line',
                        label: 'Tendance (EMA)',
                        data: smoothCurve,
                        borderColor: '#4169e1',
                        backgroundColor: 'rgba(65, 105, 225, 0.2)',
                        fill: true,
                        tension: 0.4,
                        pointRadius: 0,
                        borderWidth: 3,
                        zIndex: 5
                    },
                    {
                        type: 'line',
                        label: 'Données Brutes',
                        data: rawCurve,
                        borderColor: 'rgba(255, 255, 255, 0.2)',
                        borderDash: [5, 5],
                        fill: false,
                        tension: 0.1,
                        pointRadius: 0,
                        borderWidth: 1,
                        zIndex: 1
                    }
                ]
            },
            options: {
                responsive: true, maintainAspectRatio: false,
                plugins: {
                    legend: { labels: { color: '#ffffff', font: { family: 'Exo' } } },
                    tooltip: {
                        callbacks: {
                            label: function(ctx) {
                                if (ctx.dataset.type === 'scatter') {
                                    return ` 🎮 Transition vers : ${ctx.raw.gameName}`;
                                }
                                return `${ctx.raw}% (${appCore.i18n.t('analytics.bubble_viewers').split(' : ')[0]})`;
                            }
                        }
                    }
                },
                scales: {
                    x: { ticks: { color: 'rgba(255,255,255,0.6)' }, grid: { color: 'rgba(255,255,255,0.05)' } },
                    y: { min: 0, max: 105, ticks: { color: '#ffffff', callback: (val) => val + '%' }, grid: { color: 'rgba(255,255,255,0.1)' } }
                }
            }
        });
    }

    selector.addEventListener('change', (e) => { if (e.target.value) loadSessionData(e.target.value); });
    loadSessions();
});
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

        // 1. Agréger les spectateurs de toutes les plateformes par fenêtre de 5 minutes
        const aggregated = {};
        metrics.forEach(m => {
            const t = new Date(m.timestamp).getTime();
            const roundedTime = Math.round(t / 300000) * 300000; // Arrondi aux 5 minutes les plus proches
            
            if (!aggregated[roundedTime]) aggregated[roundedTime] = { viewers: 0 };
            aggregated[roundedTime].viewers += m.true_viewer_count;
        });

        const sortedTimes = Object.keys(aggregated).sort((a, b) => a - b);
        if (sortedTimes.length === 0) return;

        const startTime = parseInt(sortedTimes[0]);

        // 2. Extraire le pic absolu
        let peakViewers = 0;
        let peakMinutes = 0;
        let totalViewersSum = 0;

        const dataPoints = sortedTimes.map(timeStr => {
            const t = parseInt(timeStr);
            const minutesElapsed = Math.floor((t - startTime) / 60000);
            const viewers = aggregated[timeStr].viewers;

            if (viewers > peakViewers) {
                peakViewers = viewers;
                peakMinutes = minutesElapsed;
            }
            totalViewersSum += viewers;

            return { x: minutesElapsed, y: viewers };
        });

        // 3. Calculer les KPIs
        const avgViewers = totalViewersSum / dataPoints.length;
        const avgRetention = peakViewers > 0 ? Math.round((avgViewers / peakViewers) * 100) : 0;
        
        const finalViewers = dataPoints[dataPoints.length - 1].y;
        const finalChurn = peakViewers > 0 ? Math.round(100 - ((finalViewers / peakViewers) * 100)) : 0;

        document.getElementById('kpi-avg-retention').textContent = `${avgRetention}%`;
        document.getElementById('kpi-final-churn').textContent = `${finalChurn}%`;
        document.getElementById('kpi-time-to-peak').textContent = `T+${peakMinutes} min`;

        // 4. Normaliser la courbe en pourcentages (100% = Peak)
        const labels = dataPoints.map(dp => `T+${dp.x}m`);
        const retentionCurve = dataPoints.map(dp => peakViewers > 0 ? ((dp.y / peakViewers) * 100).toFixed(1) : 0);

        // 5. Générer le graphique
        const ctx = document.getElementById('retentionChart').getContext('2d');
        if (chartInstance) chartInstance.destroy();

        chartInstance = new Chart(ctx, {
            type: 'line',
            data: {
                labels: labels,
                datasets: [{
                    label: appCore.i18n.t('analytics.chart_retention_y'),
                    data: retentionCurve,
                    borderColor: '#4169e1',
                    backgroundColor: 'rgba(65, 105, 225, 0.2)',
                    fill: true,
                    tension: 0.4,
                    pointBackgroundColor: '#fff',
                    pointBorderColor: '#4169e1',
                    pointRadius: 4
                }]
            },
            options: {
                responsive: true, maintainAspectRatio: false,
                plugins: {
                    legend: { labels: { color: '#ffffff', font: { family: 'Exo' } } },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => `${ctx.raw}% (${appCore.i18n.t('analytics.bubble_viewers').split(' : ')[0]})`
                        }
                    }
                },
                scales: {
                    x: { ticks: { color: 'rgba(255,255,255,0.6)' }, grid: { color: 'rgba(255,255,255,0.05)' } },
                    y: { 
                        min: 0, max: 105, 
                        ticks: { color: '#ffffff', callback: (val) => val + '%' }, 
                        grid: { color: 'rgba(255,255,255,0.1)' } 
                    }
                }
            }
        });
    }

    selector.addEventListener('change', (e) => { if (e.target.value) loadSessionData(e.target.value); });
    loadSessions();
});
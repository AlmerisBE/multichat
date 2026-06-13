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
            renderVelocityDashboard(metrics);
        } catch (e) { console.error("Erreur de chargement des métriques", e); }
    }

    function renderVelocityDashboard(metrics) {
        if (!metrics || metrics.length === 0) return;

        // 1. Agréger les données par fenêtre de 5 minutes
        const aggregated = {};
        let totalMessages = 0;
        
        metrics.forEach(m => {
            const t = new Date(m.timestamp).getTime();
            const roundedTime = Math.round(t / 300000) * 300000;
            
            if (!aggregated[roundedTime]) aggregated[roundedTime] = { messages: 0, chatters: 0 };
            aggregated[roundedTime].messages += m.messages_count;
            aggregated[roundedTime].chatters += m.active_chatters_count;
            totalMessages += m.messages_count;
        });

        const sortedTimes = Object.keys(aggregated).sort((a, b) => a - b);
        if (sortedTimes.length === 0) return;

        const startTime = parseInt(sortedTimes[0]);

        let peakVelocity = 0;
        let sumRatio = 0;
        let ratioCount = 0;

        // 2. Extraire la vélocité et construire les points du graphique
        const dataPoints = sortedTimes.map(timeStr => {
            const t = parseInt(timeStr);
            const minutesElapsed = Math.floor((t - startTime) / 60000);
            
            const msgsIn5Min = aggregated[timeStr].messages;
            const chatters = aggregated[timeStr].chatters;
            
            // Les données Backend sont des blocs de 5 minutes. On divise pour avoir le Msg/Min.
            const velocityPerMin = (msgsIn5Min / 5); 

            if (velocityPerMin > peakVelocity) peakVelocity = velocityPerMin;
            
            // Calcul du ratio de messages par personne active pour évaluer l'intensité
            if (chatters > 0) {
                sumRatio += (msgsIn5Min / chatters);
                ratioCount++;
            }

            return { x: minutesElapsed, y: velocityPerMin.toFixed(1) };
        });

        // 3. Calculs des KPI totaux
        const totalMinutes = (dataPoints[dataPoints.length - 1].x - dataPoints[0].x) + 5; 
        const avgVelocity = totalMinutes > 0 ? (totalMessages / totalMinutes) : 0;
        const avgMsgPerChatter = ratioCount > 0 ? (sumRatio / ratioCount) : 0;

        document.getElementById('kpi-peak-velocity').textContent = peakVelocity.toFixed(1);
        document.getElementById('kpi-avg-velocity').textContent = avgVelocity.toFixed(1);
        document.getElementById('kpi-msg-per-chatter').textContent = avgMsgPerChatter.toFixed(1);

        // 4. Générer le graphique en barres
        const labels = dataPoints.map(dp => `T+${dp.x}m`);
        const velocityCurve = dataPoints.map(dp => dp.y);

        const ctx = document.getElementById('velocityChart').getContext('2d');
        if (chartInstance) chartInstance.destroy();

        chartInstance = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: labels,
                datasets: [{
                    label: appCore.i18n.t('analytics.chart_velocity_y'),
                    data: velocityCurve,
                    backgroundColor: 'rgba(255, 0, 127, 0.6)',
                    borderColor: '#ff007f',
                    borderWidth: 1,
                    borderRadius: 4
                }]
            },
            options: {
                responsive: true, maintainAspectRatio: false,
                plugins: {
                    legend: { labels: { color: '#ffffff', font: { family: 'Exo' } } }
                },
                scales: {
                    x: { ticks: { color: 'rgba(255,255,255,0.6)' }, grid: { display: false } },
                    y: { 
                        beginAtZero: true, 
                        ticks: { color: '#ffffff' }, 
                        grid: { color: 'rgba(255,255,255,0.1)' } 
                    }
                }
            }
        });
    }

    selector.addEventListener('change', (e) => { if (e.target.value) loadSessionData(e.target.value); });
    loadSessions();
});
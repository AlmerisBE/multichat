document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady; 

    const selector = document.getElementById('session-selector');
    const metricSelector = document.getElementById('metric-selector');
    let chartInstance = null;
    let globalChartInstance = null;
    let globalStats = [];

    // ⚡ NOUVEAU : Fonction universelle et blindée pour forcer l'interprétation UTC
    function parseSQLiteDate(dateInput) {
        if (!dateInput) return new Date();
        if (typeof dateInput === 'number') return new Date(dateInput);
        
        let safeStr = String(dateInput);
        // Transforme "2026-06-12 18:50:00" en "2026-06-12T18:50:00Z"
        if (safeStr.includes(' ') && !safeStr.includes('T')) {
            safeStr = safeStr.replace(' ', 'T');
        }
        if (!safeStr.endsWith('Z')) {
            safeStr += 'Z';
        }
        return new Date(safeStr);
    }

    // 1. Chargement de l'historique des sessions
    async function loadSessions() {
        try {
            const res = await fetch('/api/analytics/sessions');
            const sessions = await res.json();
            
            selector.innerHTML = '';
            if (sessions.length === 0) {
                selector.innerHTML = '<option value="">Aucune diffusion enregistrée.</option>';
                selector.disabled = true;
                return;
            }

            sessions.forEach(s => {
                // ⚡ On passe par notre parseur blindé
                const startObj = parseSQLiteDate(s.start_time);
                
                const weekday = startObj.toLocaleDateString(navigator.language, { weekday: 'long' });
                const capitalizedWeekday = weekday.charAt(0).toUpperCase() + weekday.slice(1);
                const dateStr = startObj.toLocaleDateString(navigator.language, { day: '2-digit', month: '2-digit', year: 'numeric' });
                const startTimeStr = startObj.toLocaleTimeString(navigator.language, { hour: '2-digit', minute: '2-digit' });
                
                let timingInfo = `${startTimeStr} (En cours...)`;

                if (s.end_time) {
                    const endObj = parseSQLiteDate(s.end_time); // ⚡ Idem ici
                    const endTimeStr = endObj.toLocaleTimeString(navigator.language, { hour: '2-digit', minute: '2-digit' });
                    
                    const diffMs = Math.max(0, endObj - startObj);
                    const totalMins = Math.floor(diffMs / 60000);
                    const h = Math.floor(totalMins / 60);
                    const m = totalMins % 60;
                    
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

    // 2. Chargement des métriques d'une session
    async function loadSessionData(sessionId) {
        try {
            const res = await fetch(`/api/analytics/sessions/${sessionId}`);
            const metrics = await res.json();
            renderDashboard(metrics);
        } catch (e) { console.error("Erreur de chargement des métriques", e); }
    }

    function renderDashboard(metrics) {
        if (!metrics || metrics.length === 0) return;

        let totalMessages = 0;
        let maxViewers = 0;
        let totalActiveChatters = 0;

        const timestampsSet = new Set();
        const datasetsByPlatform = {};

        metrics.forEach(m => {
            // ⚡ Conversion dynamique des étiquettes de l'axe X (Graphique)
            const dateObj = parseSQLiteDate(m.timestamp);
            const timeLabel = dateObj.toLocaleTimeString(navigator.language, { hour: '2-digit', minute: '2-digit' });
            timestampsSet.add(timeLabel);

            totalMessages += m.messages_count;
            if (m.true_viewer_count > maxViewers) maxViewers = m.true_viewer_count;
            totalActiveChatters += m.active_chatters_count;

            if (!datasetsByPlatform[m.platform]) {
                const pConfig = appCore.platforms[m.platform] || { displayName: m.platform, color: '#ffffff' };
                datasetsByPlatform[m.platform] = {
                    label: `Spectateurs (${pConfig.displayName})`,
                    data: [],
                    borderColor: pConfig.color,
                    backgroundColor: pConfig.color + '33',
                    fill: true,
                    tension: 0.4
                };
            }
            datasetsByPlatform[m.platform].data.push(m.true_viewer_count);
        });

        document.getElementById('kpi-viewers').textContent = maxViewers;
        document.getElementById('kpi-messages').textContent = totalMessages;
        const avgEngagement = maxViewers > 0 ? Math.min(100, Math.round((totalActiveChatters / metrics.length) / maxViewers * 100)) : 0;
        document.getElementById('kpi-engagement').textContent = `${avgEngagement}%`;

        const ctx = document.getElementById('viewersChart').getContext('2d');
        if (chartInstance) chartInstance.destroy();
        chartInstance = new Chart(ctx, {
            type: 'line',
            data: { labels: Array.from(timestampsSet), datasets: Object.values(datasetsByPlatform) },
            options: {
                responsive: true, maintainAspectRatio: false,
                plugins: { legend: { labels: { color: '#ffffff' } } },
                scales: {
                    x: { ticks: { color: 'rgba(255,255,255,0.6)' }, grid: { color: 'rgba(255,255,255,0.05)' } },
                    y: { beginAtZero: true, ticks: { color: '#ffffff' }, grid: { color: 'rgba(255,255,255,0.1)' } }
                }
            }
        });
    }

    async function loadGlobalStats() {
        try {
            const res = await fetch('/api/analytics/global');
            globalStats = await res.json();
            renderGlobalChart();
        } catch(e) { console.error(e); }
    }

    function renderGlobalChart() {
        if (!globalStats || globalStats.length === 0) return;
        const metricType = metricSelector.value;
        
        const colors = ['#00ffcc', '#9a22b8', '#ff007f', '#ffd700', '#00b893', '#ff4500', '#4169e1'];
        let colorIndex = 0;
        const gameData = {};
        let maxMetricValue = 0;

        globalStats.forEach(s => {
            let val = 0;
            if (metricType === 'viewers') val = s.max_viewers || 0;
            else if (metricType === 'messages') val = s.total_messages || 0;
            else if (metricType === 'engagement') val = s.max_viewers > 0 ? ((s.avg_chatters || 0) / s.max_viewers) * 100 : 0;
            if (val > maxMetricValue) maxMetricValue = val;
        });

        globalStats.forEach(s => {
            if (!s.start_time) return;
            // ⚡ Calcul de la bulle avec notre parseur
            const dateObj = parseSQLiteDate(s.start_time);
            
            const dayIndex = dateObj.getDay(); 
            const adjustedDay = dayIndex === 0 ? 7 : dayIndex;
            const hour = dateObj.getHours(); // Sera automatiquement à l'heure locale (Bruxelles)

            let rawValue = 0;
            if (metricType === 'viewers') rawValue = s.max_viewers || 0;
            else if (metricType === 'messages') rawValue = s.total_messages || 0;
            else if (metricType === 'engagement') rawValue = s.max_viewers > 0 ? ((s.avg_chatters || 0) / s.max_viewers) * 100 : 0;

            let normalizedRadius = maxMetricValue > 0 ? (rawValue / maxMetricValue) * 35 : 5;
            normalizedRadius = Math.max(5, normalizedRadius);

            const gameName = s.games || 'Non spécifié';
            if (!gameData[gameName]) {
                gameData[gameName] = {
                    label: gameName,
                    data: [],
                    backgroundColor: colors[colorIndex % colors.length] + '99',
                    borderColor: colors[colorIndex % colors.length],
                    borderWidth: 2
                };
                colorIndex++;
            }

            gameData[gameName].data.push({
                x: adjustedDay,
                y: hour,        
                r: normalizedRadius,
                rawLabel: `${gameName} - Jour: ${dateObj.toLocaleDateString(navigator.language, {weekday: 'long'})}, ${hour}h00\nValeur: ${Math.round(rawValue)}`
            });
        });

        const ctx = document.getElementById('globalBubbleChart').getContext('2d');
        if (globalChartInstance) globalChartInstance.destroy();

        globalChartInstance = new Chart(ctx, {
            type: 'bubble',
            data: { datasets: Object.values(gameData) },
            options: {
                responsive: true, maintainAspectRatio: false,
                plugins: {
                    legend: { labels: { color: '#fff', font: { family: 'Exo' } } },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => ctx.raw.rawLabel.split('\n')
                        }
                    }
                },
                scales: {
                    x: { 
                        title: { display: false },
                        min: 0, max: 8,
                        ticks: {
                            stepSize: 1, color: '#fff', font: { family: 'Exo', weight: 'bold' },
                            callback: function(value) {
                                const days = ['', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
                                return days[value] || '';
                            }
                        },
                        grid: { color: 'rgba(255,255,255,0.05)' } 
                    },
                    y: { 
                        title: { display: true, text: 'Heure du lancement de la session', color: 'rgba(255,255,255,0.5)' },
                        min: 0, max: 23, 
                        ticks: { stepSize: 1, color: '#fff' }, 
                        grid: { color: 'rgba(255,255,255,0.05)' } 
                    }
                }
            }
        });
    }

    selector.addEventListener('change', (e) => { if (e.target.value) loadSessionData(e.target.value); });
    metricSelector.addEventListener('change', renderGlobalChart);

    loadSessions();
    loadGlobalStats();
});
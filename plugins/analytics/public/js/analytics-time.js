document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady; 

    const metricSelector = document.getElementById('metric-selector');
    let globalChartInstance = null;
    let globalStats = [];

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
            const dateObj = appCore.time.parse(s.start_time);
            
            const dayIndex = dateObj.getDay(); 
            const adjustedDay = dayIndex === 0 ? 7 : dayIndex;
            const hour = dateObj.getHours();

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

            let rawLabelText = appCore.i18n.t('analytics.bubble_tooltip')
                .replace('{game}', gameName)
                .replace('{day}', appCore.time.formatDayName(s.start_time))
                .replace('{hour}', hour)
                .replace('{value}', Math.round(rawValue));

            gameData[gameName].data.push({
                x: adjustedDay,
                y: hour,        
                r: normalizedRadius,
                rawLabel: rawLabelText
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
                    tooltip: { callbacks: { label: (ctx) => ctx.raw.rawLabel.split('\n') } }
                },
                scales: {
                    x: { 
                        title: { display: false },
                        min: 0, max: 8,
                        ticks: {
                            stepSize: 1, color: '#fff', font: { family: 'Exo', weight: 'bold' },
                            callback: function(value) {
                                const daysArray = appCore.i18n.t('analytics.axis_days');
                                const daysList = Array.isArray(daysArray) ? [''].concat(daysArray) : ['', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
                                return daysList[value] || '';
                            }
                        },
                        grid: { color: 'rgba(255,255,255,0.05)' } 
                    },
                    y: { 
                        title: { display: true, text: appCore.i18n.t('analytics.chart_axis_y_launch') !== '[analytics.chart_axis_y_launch]' ? appCore.i18n.t('analytics.chart_axis_y_launch') : 'Heure du lancement de la session', color: 'rgba(255,255,255,0.5)' },
                        min: 0, max: 23, 
                        ticks: { stepSize: 1, color: '#fff' }, 
                        grid: { color: 'rgba(255,255,255,0.05)' } 
                    }
                }
            }
        });
    }

    metricSelector.addEventListener('change', renderGlobalChart);
    loadGlobalStats();
});
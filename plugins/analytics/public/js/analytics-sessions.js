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

            // ⚡ NOUVEAU : Deep-linking depuis le calendrier
            const urlParams = new URLSearchParams(window.location.search);
            const requestedSession = urlParams.get('session');

            if (requestedSession && Array.from(selector.options).some(o => o.value == requestedSession)) {
                selector.value = requestedSession;
                loadSessionData(requestedSession);
            } else {
                loadSessionData(sessions[0].id); // Comportement par défaut (dernière session)
            }

        } catch (e) { console.error("Erreur de chargement des sessions", e); }
    }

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
            const timeLabel = appCore.time.formatTime(m.timestamp);
            timestampsSet.add(timeLabel);

            totalMessages += m.messages_count;
            if (m.true_viewer_count > maxViewers) maxViewers = m.true_viewer_count;
            totalActiveChatters += m.active_chatters_count;

            if (!datasetsByPlatform[m.platform]) {
                const pConfig = appCore.platforms[m.platform] || { displayName: m.platform, color: '#ffffff' };
                datasetsByPlatform[m.platform] = {
                    label: appCore.i18n.t('analytics.chart_legend_viewers').replace('{platform}', pConfig.displayName),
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

    selector.addEventListener('change', (e) => { if (e.target.value) loadSessionData(e.target.value); });
    loadSessions();
});
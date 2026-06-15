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

    let currentMetrics = []; // Pour garder en mémoire les données du fetch
    const includeBotsToggle = document.getElementById('include-bots-toggle');

    async function loadSessionData(sessionId) {
        try {
            const res = await fetch(`/api/analytics/sessions/${sessionId}`);
            currentMetrics = await res.json(); // On stocke globalement
            renderVelocityDashboard(currentMetrics);
        } catch (e) { console.error("Erreur", e); }
    }

    // On re-rend le graphique si on coche/décoche la case
    includeBotsToggle.addEventListener('change', () => renderVelocityDashboard(currentMetrics));

    function renderVelocityDashboard(metrics) {
        if (!metrics || metrics.length === 0) return;
        const includeBots = includeBotsToggle.checked; // ⚡ Lecture de l'état

        const aggregated = {};
        let totalMessages = 0;
        
        metrics.forEach(m => {
            const t = new Date(m.timestamp).getTime();
            const roundedTime = Math.round(t / 300000) * 300000;
            if (!aggregated[roundedTime]) aggregated[roundedTime] = { messages: 0, chatters: 0 };
            
            // ⚡ MATHS : On additionne dynamiquement selon le choix !
            let msgs = m.messages_count;
            let chats = m.active_chatters_count;
            
            if (includeBots) {
                msgs += (m.ignored_messages_count || 0);
                chats += (m.ignored_chatters_count || 0);
            }

            aggregated[roundedTime].messages += msgs;
            aggregated[roundedTime].chatters += chats;
            totalMessages += msgs;
        });

        const sortedTimes = Object.keys(aggregated).sort((a, b) => a - b);
        if (sortedTimes.length === 0) return;

        const startTime = parseInt(sortedTimes[0]);

        let peakVelocity = 0;
        let sumRatio = 0;
        let ratioCount = 0;

        // Variables pour la Détection de Hype (SMA)
        const velocityHistory = [];
        const barColors = [];
        const barBorders = [];
        const customTooltips = [];

        // 2. Moteur Mathématique : SMA et Intensité
        const dataPoints = sortedTimes.map(timeStr => {
            const t = parseInt(timeStr);
            const minutesElapsed = Math.floor((t - startTime) / 60000);
            
            const msgsIn5Min = aggregated[timeStr].messages;
            const chatters = aggregated[timeStr].chatters;
            const velocityPerMin = (msgsIn5Min / 5); 

            if (velocityPerMin > peakVelocity) peakVelocity = velocityPerMin;
            
            // Calcul de l'Intensité Organique (It = M / C)
            const intensity = chatters > 0 ? (msgsIn5Min / chatters) : 0;
            if (chatters > 0) {
                sumRatio += intensity;
                ratioCount++;
            }

            // A. Analyse du Spam via l'Intensité
            let color = 'rgba(154, 34, 184, 0.6)'; // Violet de base (Sain)
            let border = '#9a22b8';
            let tooltipTag = "";

            if (intensity > 8) {
                // SPAM DÉTECTÉ : Trop de messages par personne
                color = 'rgba(230, 33, 23, 0.6)'; // Rouge
                border = '#e62117';
                tooltipTag = "⚠️ Alerte Spam (Intensité anormale)";
            } else if (intensity >= 4 && intensity <= 8) {
                // HYPE SAINE : Forte activité organique
                color = 'rgba(0, 255, 204, 0.6)'; // Vert Cyan
                border = '#00ffcc';
                tooltipTag = "✨ Forte interactivité";
            }

            // B. Détection de Pic (SMA)
            let isSpike = false;
            if (velocityHistory.length >= 3) {
                // SMA sur les 3 dernières fenêtres (15 min)
                const sma = (velocityHistory[velocityHistory.length-1] + velocityHistory[velocityHistory.length-2] + velocityHistory[velocityHistory.length-3]) / 3;
                // Si la vélocité actuelle dépasse de 50% la moyenne récente, et qu'il y a un volume minimum
                if (velocityPerMin > (sma * 1.5) && velocityPerMin > 5) {
                    isSpike = true;
                }
            }

            if (isSpike && intensity <= 8) {
                color = 'rgba(255, 215, 0, 0.8)'; // Doré pour une vraie Hype
                border = '#ffd700';
                tooltipTag = "🔥 PIC DE HYPE DÉTECTÉ !";
            }

            velocityHistory.push(velocityPerMin);
            barColors.push(color);
            barBorders.push(border);
            customTooltips.push(tooltipTag);

            return { x: minutesElapsed, y: velocityPerMin.toFixed(1) };
        });

        // 3. Mise à jour HTML
        const totalMinutes = (dataPoints[dataPoints.length - 1].x - dataPoints[0].x) + 5; 
        const avgVelocity = totalMinutes > 0 ? (totalMessages / totalMinutes) : 0;
        const avgMsgPerChatter = ratioCount > 0 ? (sumRatio / ratioCount) : 0;

        document.getElementById('kpi-peak-velocity').textContent = peakVelocity.toFixed(1);
        document.getElementById('kpi-avg-velocity').textContent = avgVelocity.toFixed(1);
        document.getElementById('kpi-msg-per-chatter').textContent = avgMsgPerChatter.toFixed(1);

        // 4. Génération Chart.js avec coloration dynamique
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
                    backgroundColor: barColors, // Injection du tableau de couleurs intelligentes
                    borderColor: barBorders,
                    borderWidth: 1,
                    borderRadius: 4
                }]
            },
            options: {
                responsive: true, maintainAspectRatio: false,
                plugins: {
                    legend: { labels: { color: '#ffffff', font: { family: 'Exo' } } },
                    tooltip: {
                        callbacks: {
                            afterLabel: function(context) {
                                const index = context.dataIndex;
                                return customTooltips[index] ? `\n${customTooltips[index]}` : '';
                            }
                        }
                    }
                },
                scales: {
                    x: { ticks: { color: 'rgba(255,255,255,0.6)' }, grid: { display: false } },
                    y: { beginAtZero: true, ticks: { color: '#ffffff' }, grid: { color: 'rgba(255,255,255,0.1)' } }
                }
            }
        });
    }

    selector.addEventListener('change', (e) => { if (e.target.value) loadSessionData(e.target.value); });
    loadSessions();
});
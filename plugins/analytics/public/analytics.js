// plugins/analytics/public/analytics.js

document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady; // Indispensable pour avoir les couleurs des plateformes !

    const selector = document.getElementById('session-selector');
    let chartInstance = null;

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
                const date = new Date(s.start_time).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
                const duration = s.end_time ? 'Terminée' : 'En cours...';
                
                const option = document.createElement('option');
                option.value = s.id;
                option.textContent = `Session #${s.id} — ${date} (${duration})`;
                selector.appendChild(option);
            });

            // Charge les données de la première session par défaut
            loadSessionData(sessions[0].id);

        } catch (e) {
            console.error("Erreur de chargement des sessions", e);
        }
    }

    // 2. Chargement des métriques d'une session spécifique
    async function loadSessionData(sessionId) {
        try {
            const res = await fetch(`/api/analytics/sessions/${sessionId}`);
            const metrics = await res.json();
            renderDashboard(metrics);
        } catch (e) {
            console.error("Erreur de chargement des métriques", e);
        }
    }

    // 3. Mise à jour de l'UI (KPIs et Graphique)
    function renderDashboard(metrics) {
        if (!metrics || metrics.length === 0) return;

        let totalMessages = 0;
        let maxViewers = 0;
        let totalActiveChatters = 0;

        // Préparation des données agnostiques pour Chart.js
        const timestampsSet = new Set();
        const datasetsByPlatform = {};

        metrics.forEach(m => {
            const timeLabel = new Date(m.timestamp).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
            timestampsSet.add(timeLabel);

            totalMessages += m.messages_count;
            
            // Calcul du pic cumulé à un instant T (approximatif si décalage de ms, mais robuste)
            if (m.true_viewer_count > maxViewers) maxViewers = m.true_viewer_count;
            totalActiveChatters += m.active_chatters_count;

            // Groupement dynamique par plateforme (Agnostique)
            if (!datasetsByPlatform[m.platform]) {
                const pConfig = appCore.platforms[m.platform] || { displayName: m.platform, color: '#ffffff' };
                datasetsByPlatform[m.platform] = {
                    label: `Spectateurs (${pConfig.displayName})`,
                    data: [],
                    borderColor: pConfig.color,
                    backgroundColor: pConfig.color + '33', // Version transparente
                    fill: true,
                    tension: 0.4
                };
            }
            datasetsByPlatform[m.platform].data.push(m.true_viewer_count);
        });

        // Mise à jour des cartes KPI
        document.getElementById('kpi-viewers').textContent = maxViewers;
        document.getElementById('kpi-messages').textContent = totalMessages;
        
        // Règle de 3 pour le taux d'engagement moyen
        const avgEngagement = maxViewers > 0 ? Math.min(100, Math.round((totalActiveChatters / metrics.length) / maxViewers * 100)) : 0;
        document.getElementById('kpi-engagement').textContent = `${avgEngagement}%`;

        // Rendu du Graphique
        renderChart(Array.from(timestampsSet), Object.values(datasetsByPlatform));
    }

    function renderChart(labels, datasets) {
        const ctx = document.getElementById('viewersChart').getContext('2d');
        
        // Destruction de l'ancien graphique s'il existe
        if (chartInstance) chartInstance.destroy();

        chartInstance = new Chart(ctx, {
            type: 'line',
            data: { labels, datasets },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { labels: { color: '#ffffff' } }
                },
                scales: {
                    x: { ticks: { color: '#rgba(255,255,255,0.6)' }, grid: { color: 'rgba(255,255,255,0.05)' } },
                    y: { beginAtZero: true, ticks: { color: '#ffffff' }, grid: { color: 'rgba(255,255,255,0.1)' } }
                }
            }
        });
    }

    // Écouteur pour changer de session
    selector.addEventListener('change', (e) => {
        if (e.target.value) loadSessionData(e.target.value);
    });

    loadSessions();
});
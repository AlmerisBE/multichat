document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady;

    const userId = window.location.pathname.split('/').pop();

    try {
        const res = await fetch(`/api/users/${userId}/stats`);
        if (!res.ok) throw new Error("Impossible de charger les statistiques.");
        const data = await res.json();

        // Titre et Plateformes
        document.getElementById('header-title').textContent = `@${data.user.username} (Créé le ${appCore.time.formatDate(data.user.created_at)})`;
        const badgesContainer = document.getElementById('platforms-badges');
        data.platforms.forEach(plat => {
            const config = appCore.platforms[plat];
            if (config) badgesContainer.innerHTML += `<span class="platform-badge ${plat}" style="background: ${config.color}"><i class="bi ${config.icon}"></i> ${config.displayName}</span>`;
        });
        if (data.platforms.length === 0) badgesContainer.innerHTML = `<span style="color: gray; font-style: italic; font-size: 0.85rem;">Aucun compte lié</span>`;

        // Extraction des données temporelles
        const labels = data.stats.map(s => appCore.time.formatDate(s.day));
        const viewersData = data.stats.map(s => s.avg_viewers || 0);
        const sessionsData = data.stats.map(s => s.sessions_count || 0);
        const mediaData = data.stats.map(s => s.media_played || 0);

        // Options génériques
        const chartOptions = { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { ticks: { color: 'rgba(255,255,255,0.6)' }, grid: { display: false } }, y: { beginAtZero: true, ticks: { color: '#ffffff', precision: 0 }, grid: { color: 'rgba(255,255,255,0.1)' } } } };

        // 1. Graphique Spectateurs
        new Chart(document.getElementById('chart-viewers').getContext('2d'), {
            type: 'line',
            data: { labels, datasets: [{ label: 'Spectateurs (Moyenne)', data: viewersData, borderColor: '#00ffcc', backgroundColor: 'rgba(0, 255, 204, 0.1)', fill: true, tension: 0.4 }] },
            options: chartOptions
        });

        // 2. Graphique Sessions
        new Chart(document.getElementById('chart-sessions').getContext('2d'), {
            type: 'bar',
            data: { labels, datasets: [{ label: 'Lives diffusés', data: sessionsData, backgroundColor: '#9a22b8', borderRadius: 4 }] },
            options: chartOptions
        });

        // 3. Graphique Médias (Régie)
        new Chart(document.getElementById('chart-media').getContext('2d'), {
            type: 'bar',
            data: { labels, datasets: [{ label: 'Médias déclenchés', data: mediaData, backgroundColor: '#ff007f', borderRadius: 4 }] },
            options: chartOptions
        });

    } catch (e) {
        appCore.showToast(e.message, true);
    }
});
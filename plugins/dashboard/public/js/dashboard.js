document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady;

    // --- ⏱️ GESTION DU MINUTEUR LOCAL (Temporaire en attendant la synchro serveur) ---
    let isLive = false;
    let liveSeconds = 0;
    let timerInterval = null;
    const timerEl = document.getElementById('live-timer');

    function updateTimerDisplay() {
        const h = Math.floor(liveSeconds / 3600).toString().padStart(2, '0');
        const m = Math.floor((liveSeconds % 3600) / 60).toString().padStart(2, '0');
        const s = (liveSeconds % 60).toString().padStart(2, '0');
        timerEl.textContent = `${h}:${m}:${s}`;
    }

    appCore.socket.on('onair-status-update', (data) => {
        isLive = data.isOnAir;
        if (isLive) {
            timerEl.classList.add('active');
            if (!timerInterval) timerInterval = setInterval(() => { liveSeconds++; updateTimerDisplay(); }, 1000);
        } else {
            timerEl.classList.remove('active');
            clearInterval(timerInterval);
            timerInterval = null;
        }
    });

    // --- 💬 CHAT ---
    const chatList = document.getElementById('dash-chat');
    const chatContainer = document.getElementById('chat-container');
    let msgCountTick = 0; // Pour le graphique

    appCore.socket.on('chat-message', (msg) => {
        msgCountTick++;
        const li = document.createElement('li');
        // ⚡ NOUVEAU : On attache la classe de la plateforme pour le filtre CSS
        li.className = `dash-chat-item ${msg.platform}`;

        const color = msg.color || (msg.platform === 'youtube' ? '#FF0000' : '#6441A5');
        const icon = msg.platform === 'youtube' ? 'bi-youtube' : 'bi-twitch';

        li.innerHTML = `
            <i class="bi ${icon}" style="color: ${color}; font-size: 0.8rem; margin-right: 4px;"></i>
            <span class="dash-chat-author" style="color: ${color};">${msg.author}</span>
            <span style="color: var(--text-pure);">${msg.text || appCore.i18n.t('dashboard.fallback_interaction')}</span>
        `;

        const isAtBottom = (chatContainer.scrollHeight - chatContainer.scrollTop - chatContainer.clientHeight) <= 50;
        chatList.appendChild(li);
        if (isAtBottom) chatContainer.scrollTop = chatContainer.scrollHeight;
        if (chatList.children.length > 100) chatList.firstChild.remove();
    });

    // ⚡ NOUVEAU : Logique de Filtrage
    document.querySelectorAll('.filter-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const plat = e.target.dataset.platform;
            e.target.classList.toggle('active');

            if (e.target.classList.contains('active')) {
                chatList.classList.remove(`hide-${plat}`);
            } else {
                chatList.classList.add(`hide-${plat}`);
            }

            // Re-scroll en bas pour éviter d'être perdu
            chatContainer.scrollTop = chatContainer.scrollHeight;
        });
    });

    // ⚡ NOUVEAU : Logique des boutons de cible d'envoi
    document.querySelectorAll('.dash-target-btn').forEach(btn => {
        btn.addEventListener('click', () => btn.classList.toggle('active'));
    });

    // ⚡ NOUVEAU : Soumission du formulaire d'envoi
    document.getElementById('dash-chat-send-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const input = document.getElementById('dash-chat-input');
        const text = input.value.trim();
        if (!text) return;

        // Récupération des plateformes actives
        const platforms = Array.from(document.querySelectorAll('.dash-target-btn.active')).map(b => b.dataset.platform);
        if (platforms.length === 0) return appCore.showToast(appCore.i18n.t('dashboard.no_platform'), true);

        input.value = ''; // Vidage du champ

        // Rendu optimiste (Affichage immédiat)
        platforms.forEach(plat => {
            const li = document.createElement('li');
            li.className = `dash-chat-item ${plat}`;
            const icon = plat === 'youtube' ? 'bi-youtube' : 'bi-twitch';
            const color = '#00ffcc'; // Couleur locale Focal

            // On réutilise la traduction "Focal (Vous)" du module Chat !
            li.innerHTML = `
                <i class="bi ${icon}" style="color: ${color}; font-size: 0.8rem; margin-right: 4px;"></i>
                <span class="dash-chat-author" style="color: ${color};">${appCore.i18n.t('chat.you_label') !== '[chat.you_label]' ? appCore.i18n.t('chat.you_label') : 'Focal (Vous)'}</span>
                <span style="color: var(--text-pure);">${text}</span>
            `;
            chatList.appendChild(li);
            chatContainer.scrollTop = chatContainer.scrollHeight;
        });

        // Appel API transparent
        try {
            await fetch('/api/chat/send', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text, platforms })
            });
        } catch (err) {
            appCore.showToast(appCore.i18n.t('global.error'), true);
        }
    });

    // --- 🔔 ACTIVITÉ ---
    const activityList = document.getElementById('dash-activity');
    let eventCountTick = 0; // Pour le graphique

    appCore.socket.on('new-stream-event', (event) => {
        if (['live_online', 'live_offline'].includes(event.type)) return;
        eventCountTick++;

        const li = document.createElement('li');
        li.className = 'dash-event-card';

        const label = appCore.i18n.t(`activity.type_${event.type}`) || event.type;
        li.innerHTML = `
            <strong style="color: var(--almeris-bright);">${label}</strong><br>
            <span style="font-weight:bold;">${event.username}</span> ${event.detail_text ? `<span style="opacity:0.7; font-size:0.8rem;">— ${event.detail_text}</span>` : ''}
        `;

        activityList.insertBefore(li, activityList.firstChild);
        if (activityList.children.length > 50) activityList.lastChild.remove();
    });

    // --- 👥 SPECTATEURS ---
    const viewersList = document.getElementById('dash-viewers');
    const viewersCountEl = document.getElementById('viewers-count');
    let currentViewersCount = 0; // Pour le graphique

    appCore.socket.on('stream-metrics-update', (data) => {
        if (data.totalViewers !== undefined) currentViewersCount = data.totalViewers;
    });

    appCore.socket.on('member-list-update', (data) => {
        viewersCountEl.textContent = data.count || data.viewers?.length || 0;
        viewersList.innerHTML = '';

        const viewers = data.viewers || data;
        const sorted = [...viewers].sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));

        sorted.forEach(v => {
            const color = v.platform === 'youtube' ? '#FF0000' : '#6441A5';
            // ⚡ CORRECTION : On injecte la vraie icône au lieu d'un simple point
            const iconClass = v.platform === 'youtube' ? 'bi-youtube' : 'bi-twitch';

            const li = document.createElement('li');
            li.className = 'dash-viewer-card';
            li.innerHTML = `<span>${v.name}</span> <i class="bi ${iconClass}" style="color: ${color}; font-size: 0.85rem;"></i>`;
            viewersList.appendChild(li);
        });
    });

    // --- 📈 GRAPHIQUE EN TEMPS RÉEL ---
    const ctx = document.getElementById('live-chart').getContext('2d');
    const liveChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: Array(15).fill(''),
            datasets: [
                { label: appCore.i18n.t('dashboard.chart_viewers'), borderColor: '#00ffcc', data: Array(15).fill(0), tension: 0.3, pointRadius: 0, yAxisID: 'y' },
                { label: appCore.i18n.t('dashboard.chart_messages'), borderColor: '#9a22b8', borderDash: [5, 5], data: Array(15).fill(0), tension: 0.3, pointRadius: 0, yAxisID: 'y1' }
            ]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            animation: { duration: 0 },
            plugins: { legend: { display: false } },
            scales: {
                x: { display: false },
                y: { display: true, position: 'left', min: 0, ticks: { color: 'rgba(255,255,255,0.5)', maxTicksLimit: 5 }, grid: { color: 'rgba(255,255,255,0.05)' } },
                y1: { display: true, position: 'right', min: 0, ticks: { color: 'rgba(255,255,255,0.2)', maxTicksLimit: 5 }, grid: { display: false } }
            }
        }
    });

    // Tick toutes les 5 secondes pour mettre à jour le graphique (on multiplie par 12 pour simuler des Msg/Min)
    setInterval(() => {
        if (!isLive) return;

        const msgsPerMin = msgCountTick * 12;

        liveChart.data.datasets[0].data.shift();
        liveChart.data.datasets[0].data.push(currentViewersCount);

        liveChart.data.datasets[1].data.shift();
        liveChart.data.datasets[1].data.push(msgsPerMin);

        liveChart.update();

        // Reset des compteurs pour le prochain cycle
        msgCountTick = 0;
        eventCountTick = 0;
    }, 5000);
});
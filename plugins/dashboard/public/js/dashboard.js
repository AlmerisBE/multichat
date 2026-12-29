document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady;

    // --- ⏱️ GESTION DU MINUTEUR ---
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
    let msgCountTick = 0;

    function appendChatMessage(msg) {
        const li = document.createElement('li');
        const safePlatform = msg.platform === 'youtube' ? 'youtube' : 'twitch';
        li.className = `dash-chat-item ${safePlatform}`;
        const fallbackColor = safePlatform === 'youtube' ? '#FF0000' : '#6441A5';
        const color = (typeof msg.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(msg.color)) ? msg.color : fallbackColor;
        const icon = safePlatform === 'youtube' ? 'bi-youtube' : 'bi-twitch';

        const iconEl = document.createElement('i');
        iconEl.className = `bi ${icon}`;
        iconEl.style.cssText = `color: ${color}; font-size: 0.8rem; margin-right: 4px;`;

        const authorEl = document.createElement('span');
        authorEl.className = 'dash-chat-author';
        authorEl.style.color = color;
        authorEl.textContent = msg.author || '';

        const textEl = document.createElement('span');
        textEl.style.color = 'var(--text-pure)';
        textEl.textContent = msg.text || appCore.i18n.t('dashboard.fallback_interaction');

        li.appendChild(iconEl);
        li.appendChild(document.createTextNode(' '));
        li.appendChild(authorEl);
        li.appendChild(document.createTextNode(' '));
        li.appendChild(textEl);

        const isAtBottom = (chatContainer.scrollHeight - chatContainer.scrollTop - chatContainer.clientHeight) <= 50;
        chatList.appendChild(li);
        if (isAtBottom) chatContainer.scrollTop = chatContainer.scrollHeight;
        if (chatList.children.length > 100) chatList.firstChild.remove();
    }

    appCore.socket.on('chat-message', (msg) => {
        msgCountTick++;
        appendChatMessage(msg);
    });

    // Logique de Filtrage
    document.querySelectorAll('.filter-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const targetBtn = e.currentTarget;
            const plat = targetBtn.dataset.platform;
            targetBtn.classList.toggle('active');
            if (targetBtn.classList.contains('active')) chatList.classList.remove(`hide-${plat}`);
            else chatList.classList.add(`hide-${plat}`);
            chatContainer.scrollTop = chatContainer.scrollHeight;
        });
    });

    // Cibles et Envoi
    document.querySelectorAll('.dash-target-btn').forEach(btn => {
        btn.addEventListener('click', () => btn.classList.toggle('active'));
    });

    document.getElementById('dash-chat-send-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const input = document.getElementById('dash-chat-input');
        const text = input.value.trim();
        if (!text) return;

        const platforms = Array.from(document.querySelectorAll('.dash-target-btn.active')).map(b => b.dataset.platform);
        if (platforms.length === 0) return appCore.showToast(appCore.i18n.t('dashboard.no_platform'), true);

        const authorLabel = appCore.i18n.t('chat.you_label') !== '[chat.you_label]' ? appCore.i18n.t('chat.you_label') : 'Focal (Vous)';

        try {
            const res = await fetch('/api/chat/send', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text, platforms, authorLabel })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success || !data.sentCount) {
                throw new Error(data.error || 'send_failed');
            }
            input.value = '';
        } catch (err) {
            appCore.showToast(appCore.i18n.t('chat.send_error') !== '[chat.send_error]' ? appCore.i18n.t('chat.send_error') : appCore.i18n.t('global.error'), true);
        }
    });

    // --- 🔔 ACTIVITÉ ---
    const activityList = document.getElementById('dash-activity');
    let eventCountTick = 0;

    function appendActivityEvent(event, isNew = true) {
        if (['live_online', 'live_offline'].includes(event.type)) return;

        const li = document.createElement('li');
        li.className = 'dash-event-card';
        const label = appCore.i18n.t(`activity.type_${event.type}`) || event.type;

        const strongEl = document.createElement('strong');
        strongEl.style.color = 'var(--almeris-bright)';
        strongEl.textContent = label;

        const userEl = document.createElement('span');
        userEl.style.fontWeight = 'bold';
        userEl.textContent = event.username || '';

        li.appendChild(strongEl);
        li.appendChild(document.createElement('br'));
        li.appendChild(userEl);

        if (event.detail_text) {
            li.appendChild(document.createTextNode(' '));
            const detailEl = document.createElement('span');
            detailEl.style.cssText = 'opacity:0.7; font-size:0.8rem;';
            detailEl.textContent = `— ${event.detail_text}`;
            li.appendChild(detailEl);
        }

        if (isNew) activityList.insertBefore(li, activityList.firstChild);
        else activityList.appendChild(li);

        if (activityList.children.length > 50) activityList.lastChild.remove();
    }

    appCore.socket.on('new-stream-event', (event) => {
        eventCountTick++;
        appendActivityEvent(event, true);
    });

    // ⚡ RESTAURATION : Historique d'Activité depuis SQLite (Natif dans Focal)
    appCore.socket.on('activity-history', (events) => {
        activityList.innerHTML = '';
        events.forEach(ev => appendActivityEvent(ev, false));
    });

    // --- 👥 SPECTATEURS ---
    const viewersList = document.getElementById('dash-viewers');
    const viewersCountEl = document.getElementById('viewers-count');
    let currentViewersCount = 0;

    appCore.socket.on('stream-metrics-update', (data) => {
        if (data.totalViewers !== undefined) currentViewersCount = data.totalViewers;
    });

    function renderViewers(viewersArray) {
        viewersCountEl.textContent = viewersArray.length;
        viewersList.innerHTML = '';
        const sorted = [...viewersArray].sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));

        sorted.forEach(v => {
            const color = v.platform === 'youtube' ? '#FF0000' : '#6441A5';
            const iconClass = v.platform === 'youtube' ? 'bi-youtube' : 'bi-twitch';
            const li = document.createElement('li');
            li.className = 'dash-viewer-card';

            const nameSpan = document.createElement('span');
            nameSpan.textContent = v.name || '';

            const iconEl = document.createElement('i');
            iconEl.className = `bi ${iconClass}`;
            iconEl.style.cssText = `color: ${color}; font-size: 0.85rem;`;

            li.appendChild(nameSpan);
            li.appendChild(document.createTextNode(' '));
            li.appendChild(iconEl);
            viewersList.appendChild(li);
        });
    }

    appCore.socket.on('member-list-update', (data) => {
        const viewers = data.viewers || data; // Compatibilité selon source
        renderViewers(viewers);
    });

    // ⚡ RESTAURATION : Historique Mémoire Spectateurs
    appCore.socket.on('dashboard-restore', (cache) => {
        if (cache.viewers) {
            const allViewers = [];
            for (const plat in cache.viewers) allViewers.push(...cache.viewers[plat]);
            renderViewers(allViewers);
        }
    });

    // ⚡ RESTAURATION : Historique Chat depuis SQLite
    appCore.socket.on('chat-history', (messages) => {
        chatList.innerHTML = '';
        messages.forEach(msg => appendChatMessage(msg));
    });

    // --- 📈 GRAPHIQUE EN TEMPS RÉEL (inchangé) ---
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

    setInterval(() => {
        if (!isLive) return;
        const msgsPerMin = msgCountTick * 12;
        liveChart.data.datasets[0].data.shift();
        liveChart.data.datasets[0].data.push(currentViewersCount);
        liveChart.data.datasets[1].data.shift();
        liveChart.data.datasets[1].data.push(msgsPerMin);
        liveChart.update();
        msgCountTick = 0;
        eventCountTick = 0;
    }, 5000);
});
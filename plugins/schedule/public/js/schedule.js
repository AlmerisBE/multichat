document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady;

    const form = document.getElementById('schedule-form');
    const listContainer = document.getElementById('schedule-list');

    async function loadSchedules() {
        try {
            const res = await fetch('/api/schedule');
            const data = await res.json();
            listContainer.innerHTML = '';

            if (data.length === 0) {
                listContainer.innerHTML = `<p style="text-align: center; color: var(--text-muted);">${appCore.i18n.t('schedule.empty_list')}</p>`;
                return;
            }

            data.forEach(item => {
                const card = document.createElement('div');
                card.className = 'hub-card';
                card.style.flexDirection = 'row';
                card.style.alignItems = 'center';

                const date = appCore.time.formatDateTime(item.start_time);
                const plats = item.platforms.map(p => `<span class="platform-badge ${p}"><i class="bi bi-${p}"></i> ${p}</span>`).join(' ');

                card.innerHTML = `
                    <div>
                        <h3 style="margin: 0 0 5px 0; color: #fff;">${item.game_name}</h3>
                        <p style="margin: 0; font-size: 0.9rem; color: #00ffcc;">📅 ${date} ⏱️ ${item.duration_minutes} min</p>
                        <div style="margin-top: 10px; display:flex; gap: 5px;">${plats}</div>
                    </div>
                    <button class="submit-btn" style="background: rgba(230,33,23,0.1); color: #ff4d4d; border: 1px solid #ff4d4d; width: auto; margin:0;" onclick="deleteSchedule(${item.id})">Supprimer</button>
                `;
                listContainer.appendChild(card);
            });
        } catch (e) { console.error(e); }
    }

    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        // Convertir l'heure locale HTML en timestamp ISO UTC
        const localTime = new Date(document.getElementById('sch-time').value).toISOString();
        const duration = document.getElementById('sch-duration').value;
        const game = document.getElementById('sch-game').value;

        const platforms = [];
        if (document.getElementById('sch-plat-twitch').checked) platforms.push('twitch');
        if (document.getElementById('sch-plat-youtube').checked) platforms.push('youtube');

        try {
            const res = await fetch('/api/schedule', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ start_time: localTime, duration_minutes: duration, game_name: game, platforms })
            });

            if (res.ok) {
                appCore.showToast(appCore.i18n.t('global.toast_save_success'));
                form.reset();
                loadSchedules();
            } else throw new Error("Erreur");
        } catch (e) { appCore.showToast(e.message, true); }
    });

    window.deleteSchedule = async (id) => {
        if (!confirm("Supprimer cette diffusion ?")) return;
        await fetch(`/api/schedule/${id}`, { method: 'DELETE' });
        loadSchedules();
    };

    loadSchedules();
});
/**
 * Script global injecté par le plugin Schedule.
 * Ne dépend d'aucune page spécifique et s'exécute de manière autonome.
 */
(async function initScheduleWidget() {
    // On s'assure qu'AppCore existe et a terminé son chargement
    if (!window.appCore) return;
    await window.appCore.isReady;

    async function loadNextSchedule() {
        if (document.body.classList.contains('obs-mode')) return;

        const statsBar = document.querySelector('.stats-bar');
        const onAirBtn = document.getElementById('onair-toggle');
        if (!statsBar) return;

        try {
            const res = await fetch('/api/schedule/next');
            if (!res.ok) return;
            const schedule = await res.json();

            let infoDiv = document.getElementById('focal-next-schedule');

            // Création de l'élément s'il n'existe pas encore
            if (!infoDiv) {
                infoDiv = document.createElement('div');
                infoDiv.id = 'focal-next-schedule';
                infoDiv.style.cssText = 'display:flex; align-items:center; gap:10px; font-size:0.9rem; padding:6px 14px; background:rgba(0,0,0,0.2); border-radius:8px; border:1px solid var(--border-subtle);';

                const rightGroup = document.createElement('div');
                rightGroup.style.cssText = 'display:flex; align-items:center; gap:15px;';

                if (onAirBtn) {
                    onAirBtn.parentNode.insertBefore(rightGroup, onAirBtn);
                    rightGroup.appendChild(infoDiv);
                    rightGroup.appendChild(onAirBtn);
                } else {
                    statsBar.appendChild(rightGroup);
                    rightGroup.appendChild(infoDiv);
                }
            }

            // Mise à jour du contenu
            if (schedule) {
                const dateStr = appCore.time.formatDateTime(schedule.start_time);
                const startObj = appCore.time.parse(schedule.start_time);
                const isLiveNow = Date.now() >= startObj.getTime();

                const labelKey = isLiveNow ? 'schedule.live_now' : 'schedule.next_live';
                const iconClass = isLiveNow ? 'bi-record-circle' : 'bi-calendar2-event';
                const labelColor = isLiveNow ? '#ff4d4d' : 'var(--text-muted)';
                const labelWeight = isLiveNow ? 'bold' : 'normal';

                infoDiv.innerHTML = `
                    <span style="color: ${labelColor}; font-weight: ${labelWeight};"><i class="bi ${iconClass}"></i> ${appCore.i18n.t(labelKey)}</span>
                    <strong style="color: #00ffcc; text-transform: uppercase;">${schedule.game_name}</strong>
                    <span style="opacity: 0.6; font-size: 0.85rem;">— ${dateStr}</span>
                `;
            } else {
                infoDiv.innerHTML = `
                    <span style="color: var(--text-muted);"><i class="bi bi-calendar2-x"></i> ${appCore.i18n.t('schedule.no_next_live')}</span>
                    <a href="/schedule" style="color: var(--almeris-bright); font-weight: bold; text-decoration: none;">${appCore.i18n.t('schedule.schedule_one')} <i class="bi bi-arrow-right-short"></i></a>
                `;
            }
        } catch (e) {
            console.error("[SchedulePlugin] Impossible de charger le widget global :", e);
        }
    }

    // 1. Chargement initial
    loadNextSchedule();

    // 2. Écoute des mises à jour en temps réel via le socket d'AppCore
    appCore.socket.on('schedule-updated', loadNextSchedule);
})();
document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady;

    const tbody = document.getElementById('sessions-tbody');

    async function loadSessions() {
        try {
            const res = await fetch('/api/analytics/global');
            if (!res.ok) throw new Error("Erreur serveur.");
            const sessions = await res.json();

            tbody.innerHTML = '';

            sessions.forEach(s => {
                const tr = document.createElement('tr');
                tr.style.borderBottom = '1px solid rgba(255,255,255,0.05)';

                // Formatage des dates et durée
                const startObj = appCore.time.parse(s.start_time);
                const dateStr = appCore.time.formatDate(s.start_time);
                const startTimeStr = appCore.time.formatTime(s.start_time);

                let durationStr = `<span style="color:#00ffcc;">${appCore.i18n.t('analytics.timing_live')}</span>`;
                let rawDurationStr = "En cours...";

                if (s.end_time) {
                    const endObj = appCore.time.parse(s.end_time);
                    const diffMs = Math.max(0, endObj - startObj);
                    const h = Math.floor((diffMs / 60000) / 60);
                    const m = Math.floor(diffMs / 60000) % 60;
                    rawDurationStr = h > 0 ? `${h}h${m > 0 ? m.toString().padStart(2, '0') : '00'}` : `${m}min`;

                    // Mise en évidence rouge pour les sessions très courtes (< 5 min)
                    if (h === 0 && m < 5) {
                        durationStr = `<span style="color:#ff4d4d; font-weight:bold;">${rawDurationStr}</span>`;
                    } else {
                        durationStr = rawDurationStr;
                    }
                }

                const gameStr = s.games || `<span style="color:gray; font-style:italic;">${appCore.i18n.t('analytics.not_specified')}</span>`;
                const platStr = s.platforms ? s.platforms.toUpperCase() : '-';

                // Préparation des valeurs pour le message de confirmation
                const confViewers = s.max_viewers || 0;
                const confMessages = s.total_messages || 0;

                tr.innerHTML = `
                    <td style="padding: 12px; color: #fff;">${dateStr} à ${startTimeStr}</td>
                    <td style="padding: 12px;">${durationStr}</td>
                    <td style="padding: 12px; font-size: 0.9rem;">${gameStr}</td>
                    <td style="padding: 12px; font-size: 0.8rem; font-weight:bold;">${platStr}</td>
                    <td style="padding: 12px; font-size: 0.85rem; color: var(--text-muted);">
                        👁️ ${confViewers} | 💬 ${confMessages}
                    </td>
                    <td style="padding: 12px; text-align: center;">
                        <button class="submit-btn delete-session-btn" data-id="${s.id}" 
                            title="${appCore.i18n.t('analytics.btn_delete')}" 
                            style="margin:0 auto; display:block; padding: 6px 10px; font-size: 1rem; background: rgba(230,33,23,0.1); border-color: rgba(230,33,23,0.4); color: #ff4d4d;">
                            <i class="bi bi-trash-fill"></i>
                        </button>
                    </td>
                `;

                // Attachement de l'événement de suppression avec confirmation détaillée
                const deleteBtn = tr.querySelector('.delete-session-btn');
                deleteBtn.addEventListener('click', async () => {
                    const confirmText = appCore.i18n.t('analytics.confirm_delete_session')
                        .replace('{duration}', rawDurationStr)
                        .replace('{games}', s.games || "Aucune")
                        .replace('{platforms}', platStr)
                        .replace('{viewers}', confViewers)
                        .replace('{messages}', confMessages);

                    if (confirm(confirmText)) {
                        await deleteSession(s.id);
                    }
                });

                tbody.appendChild(tr);
            });
        } catch (e) { appCore.showToast(e.message, true); }
    }

    async function deleteSession(id) {
        try {
            const res = await fetch(`/api/analytics/sessions/${id}`, { method: 'DELETE' });
            if (res.ok) {
                appCore.showToast(appCore.i18n.t('global.toast_save_success'));
                loadSessions(); // Rafraîchit le tableau
            } else {
                throw new Error(appCore.i18n.t('global.error'));
            }
        } catch (e) {
            appCore.showToast(e.message, true);
        }
    }

    loadSessions();
});
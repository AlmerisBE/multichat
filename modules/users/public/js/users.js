document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady;

    const tbody = document.getElementById('users-tbody');

    async function loadUsers() {
        try {
            const res = await fetch('/api/users');
            if (!res.ok) throw new Error("Accès refusé ou erreur serveur.");
            const users = await res.json();

            tbody.innerHTML = '';

            users.forEach(user => {
                const tr = document.createElement('tr');
                tr.style.borderBottom = '1px solid rgba(255,255,255,0.05)';
                tr.style.height = '60px';

                if (user.is_banned === 1) tr.style.backgroundColor = 'rgba(230, 33, 23, 0.05)';

                const date = appCore.time.formatDateTime(user.created_at);
                const emailHtml = user.email ? `<div>✉️ ${user.email}</div>` : '';
                const phoneHtml = user.phone ? `<div>📞 ${user.phone}</div>` : '';

                // ⚡ Traduction de la valeur vide
                const contactHtml = emailHtml || phoneHtml
                    ? `${emailHtml}${phoneHtml}`
                    : `<span style="color: gray; font-style: italic;">${appCore.i18n.t('users.not_provided')}</span>`;

                let statusHtml = '';
                if (user.is_banned === 1) {
                    statusHtml = `<span style="background: rgba(230,33,23,0.2); color: #ff4d4d; padding: 4px 8px; border-radius: 4px; font-size: 0.8rem; font-weight: bold;">${appCore.i18n.t('users.status_banned')}</span>`;
                } else if (user.is_verified === 0) {
                    statusHtml = `<span style="background: rgba(255, 204, 0, 0.2); color: #ffcc00; padding: 4px 8px; border-radius: 4px; font-size: 0.8rem; font-weight: bold;">En attente</span>`;
                } else {
                    statusHtml = `<span style="background: rgba(0,255,204,0.1); color: #00ffcc; padding: 4px 8px; border-radius: 4px; font-size: 0.8rem; font-weight: bold;">${appCore.i18n.t('users.status_active')}</span>`;
                }

                let actionBtnHtml = '';
                if (user.id === 1 || user.role_name === 'super-admin') {
                    actionBtnHtml = `<span style="color: gray; font-style: italic; font-size: 0.8rem;">${appCore.i18n.t('users.action_untouchable')}</span>`;
                } else {
                    // Conteneur Flex pour aligner les icônes proprement
                    actionBtnHtml = `<div style="display: flex; justify-content: center; gap: 8px;">`;

                    // Bouton Valider (si non vérifié)
                    if (user.is_verified === 0) {
                        actionBtnHtml += `<button class="submit-btn verify-user-btn" data-id="${user.id}" style="margin:0; padding: 6px 10px; font-size: 1rem; background: rgba(0,255,204,0.1); border: 1px solid #00ffcc; color: #00ffcc;" title="Valider manuellement"><i class="bi bi-check-circle"></i></button>`;
                    }

                    // Bouton Bannir / Réhabiliter
                    if (user.is_banned === 1) {
                        actionBtnHtml += `<button class="submit-btn toggle-ban-btn" data-id="${user.id}" data-action="unban" style="margin:0; padding: 6px 10px; font-size: 1rem; background: transparent; border: 1px solid #00ffcc; color: #00ffcc;" title="${appCore.i18n.t('users.action_rehabilitate')}"><i class="bi bi-shield-check"></i></button>`;
                    } else {
                        actionBtnHtml += `<button class="submit-btn toggle-ban-btn" data-id="${user.id}" data-action="ban" style="margin:0; padding: 6px 10px; font-size: 1rem; background: rgba(230,33,23,0.1); border-color: rgba(230,33,23,0.4); color: #ff4d4d;" title="${appCore.i18n.t('users.action_ban')}"><i class="bi bi-person-x-fill"></i></button>`;
                    }

                    // Bouton Supprimer
                    actionBtnHtml += `<button class="submit-btn delete-user-btn" data-id="${user.id}" data-username="${user.username}" style="margin:0; padding: 6px 10px; font-size: 1rem; background: var(--color-danger); border: 1px solid #ff0055; color: white;" title="Supprimer définitivement"><i class="bi bi-trash-fill"></i></button>`;

                    actionBtnHtml += `</div>`;
                }

                tr.innerHTML = `
                    <td style="padding: 12px; font-weight: bold; color: #fff;">@${user.username}</td>
                    <td style="padding: 12px; font-size: 0.85rem;">${contactHtml}</td>
                    <td style="padding: 12px; text-transform: uppercase; font-size: 0.8rem;">${user.role_name}</td>
                    <td style="padding: 12px; font-size: 0.9rem;">${date}</td>
                    <td style="padding: 12px; text-align: center;">${statusHtml}</td>
                    <td style="padding: 12px; text-align: center;">${actionBtnHtml}</td>
                `;

                tbody.appendChild(tr);
            });

            document.querySelectorAll('.toggle-ban-btn').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    const userId = e.target.getAttribute('data-id');
                    const isBanning = e.target.getAttribute('data-action') === 'ban';

                    // ⚡ Traduction de la confirmation de bannissement
                    if (isBanning && !confirm(appCore.i18n.t('users.confirm_ban'))) return;

                    await toggleBanStatus(userId, isBanning);
                });
            });

            // ⚡ Écouteur : Validation manuelle
            document.querySelectorAll('.verify-user-btn').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    if (!confirm("Voulez-vous forcer la validation de cet utilisateur ?")) return;
                    try {
                        const res = await fetch(`/api/users/${e.currentTarget.getAttribute('data-id')}/verify`, { method: 'PUT' });
                        if (res.ok) { appCore.showToast("Compte validé !"); loadUsers(); }
                    } catch (err) { appCore.showToast("Erreur lors de la validation.", true); }
                });
            });

            // ⚡ Écouteur : Suppression (DOUBLE SÉCURITÉ)
            document.querySelectorAll('.delete-user-btn').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    const username = e.currentTarget.getAttribute('data-username');
                    const userId = e.currentTarget.getAttribute('data-id');

                    // Étape 1 : Avertissement standard
                    const step1 = confirm(`ATTENTION : Vous allez supprimer DÉFINITIVEMENT @${username}.\nToutes ses données (Analytiques, Overlays, etc.) seront détruites.\n\nContinuer ?`);
                    if (!step1) return;

                    // Étape 2 : Confirmation stricte par saisie du pseudonyme
                    const step2 = prompt(`Pour confirmer, veuillez retaper le pseudonyme de l'utilisateur : ${username}`);
                    if (step2 !== username) {
                        return appCore.showToast("Suppression annulée : le pseudo saisi est incorrect.", true);
                    }

                    try {
                        const res = await fetch(`/api/users/${userId}`, { method: 'DELETE' });
                        if (res.ok) { appCore.showToast(`L'utilisateur @${username} a été supprimé.`); loadUsers(); }
                        else throw new Error("Échec");
                    } catch (err) { appCore.showToast("Erreur lors de la suppression.", true); }
                });
            });

        } catch (e) {
            appCore.showToast(e.message, true);
        }
    }

    async function toggleBanStatus(userId, isBanned) {
        try {
            const res = await fetch(`/api/users/${userId}/ban`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ is_banned: isBanned })
            });

            const data = await res.json();
            if (res.ok) {
                appCore.showToast(data.message);
                loadUsers();
            } else {
                throw new Error(data.error || appCore.i18n.t('global.error'));
            }
        } catch (e) {
            appCore.showToast(e.message, true);
        }
    }

    loadUsers();
});
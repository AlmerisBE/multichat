document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady;

    const tbody = document.getElementById('users-tbody');
    let availableRoles = [];

    function escapeHtml(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    async function loadUsers() {
        try {
            // ⚡ 1. On charge la liste des rôles une seule fois
            if (availableRoles.length === 0) {
                const rolesRes = await fetch('/api/users/roles');
                if (rolesRes.ok) availableRoles = await rolesRes.json();
            }

            const res = await fetch('/api/users');
            if (!res.ok) throw new Error("Accès refusé ou erreur serveur.");
            const users = await res.json();

            tbody.innerHTML = '';

            // On vérifie si l'utilisateur local est SuperAdmin pour lui afficher le menu déroulant
            const isSuperAdmin = appCore.uiManifest && appCore.uiManifest.some(i => i.id === 'superadmin');

            users.forEach(user => {
                const tr = document.createElement('tr');
                tr.style.borderBottom = '1px solid rgba(255,255,255,0.05)';
                tr.style.height = '60px';

                if (user.is_banned === 1) tr.style.backgroundColor = 'rgba(230, 33, 23, 0.05)';

                const date = appCore.time.formatDateTime(user.created_at);
                const emailHtml = user.email ? `<div>✉️ ${escapeHtml(user.email)}</div>` : '';
                const phoneHtml = user.phone ? `<div>📞 ${escapeHtml(user.phone)}</div>` : '';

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

                // ⚡ 2. Création de la cellule "Rôle"
                let roleHtml = '';
                if (user.id === 1 || user.role_name === 'super-admin' || !isSuperAdmin) {
                    // Intouchable ou manque de droits : on affiche juste le texte
                    roleHtml = escapeHtml(user.role_name);
                } else {
                    // Menu déroulant pour modifier le rôle
                    roleHtml = `<select class="login-input role-select" data-id="${user.id}" style="padding: 4px 8px; font-size: 0.8rem; height: auto; min-width: 120px;">`;
                    availableRoles.forEach(r => {
                        if (r.id === 1) return; // On masque la possibilité de donner le rôle SuperAdmin
                        const selected = r.id === user.role_id ? 'selected' : '';
                        roleHtml += `<option value="${escapeHtml(r.id)}" ${selected}>${escapeHtml(r.name)}</option>`;
                    });
                    roleHtml += `</select>`;
                }

                // Construction de la colonne d'actions
                let actionBtnHtml = `<div style="display: flex; justify-content: center; align-items: center; gap: 8px;">`;

                // 1. Bouton Détails (Statistiques) accessible pour TOUT LE MONDE (y compris Super-Admin)
                actionBtnHtml += `<a href="/user-details/${user.id}" class="submit-btn" style="margin:0; padding: 6px 10px; font-size: 1rem; background: rgba(154, 34, 184, 0.1); border: 1px solid var(--almeris-bright); color: var(--text-pure); display: flex; align-items: center; justify-content: center; text-decoration: none;" title="${appCore.i18n.t('users.action_stats')}"><i class="bi bi-graph-up"></i></a>`;

                // 2. Actions sensibles (Ban, Supprimer, Valider)
                if (user.id === 1 || user.role_name === 'super-admin') {
                    // Pour le Super-Admin, on affiche juste la mention
                    actionBtnHtml += `<span style="color: gray; font-style: italic; font-size: 0.8rem; margin-left: 8px;">${appCore.i18n.t('users.action_untouchable')}</span>`;
                } else {
                    // Pour les autres, on ajoute les boutons de modération
                    if (user.is_verified === 0) {
                        actionBtnHtml += `<button class="submit-btn verify-user-btn" data-id="${user.id}" style="margin:0; padding: 6px 10px; font-size: 1rem; background: rgba(0,255,204,0.1); border: 1px solid #00ffcc; color: #00ffcc;" title="Valider manuellement"><i class="bi bi-check-circle"></i></button>`;
                    }

                    if (user.is_banned === 1) {
                        actionBtnHtml += `<button class="submit-btn toggle-ban-btn" data-id="${user.id}" data-action="unban" style="margin:0; padding: 6px 10px; font-size: 1rem; background: transparent; border: 1px solid #00ffcc; color: #00ffcc;" title="${appCore.i18n.t('users.action_rehabilitate')}"><i class="bi bi-shield-check"></i></button>`;
                    } else {
                        actionBtnHtml += `<button class="submit-btn toggle-ban-btn" data-id="${user.id}" data-action="ban" style="margin:0; padding: 6px 10px; font-size: 1rem; background: rgba(230,33,23,0.1); border-color: rgba(230,33,23,0.4); color: #ff4d4d;" title="${appCore.i18n.t('users.action_ban')}"><i class="bi bi-person-x-fill"></i></button>`;
                    }

                    actionBtnHtml += `<button class="submit-btn delete-user-btn" data-id="${user.id}" data-username="${escapeHtml(user.username)}" style="margin:0; padding: 6px 10px; font-size: 1rem; background: var(--color-danger); border: 1px solid #ff0055; color: white;" title="Supprimer définitivement"><i class="bi bi-trash-fill"></i></button>`;
                }

                actionBtnHtml += `</div>`;

                tr.innerHTML = `
                    <td style="padding: 12px; font-weight: bold; color: #fff;">@${escapeHtml(user.username)}</td>
                    <td style="padding: 12px; font-size: 0.85rem;">${contactHtml}</td>
                    <td style="padding: 12px; text-transform: uppercase; font-size: 0.8rem;">${roleHtml}</td>
                    <td style="padding: 12px; font-size: 0.9rem;">${date}</td>
                    <td style="padding: 12px; text-align: center;">${statusHtml}</td>
                    <td style="padding: 12px; text-align: center;">${actionBtnHtml}</td>
                `;
                tbody.appendChild(tr);
            });

            // ⚡ 3. Écouteur : Changement de Rôle avec Confirmation
            document.querySelectorAll('.role-select').forEach(select => {
                // On stocke la valeur initiale pour pouvoir l'annuler
                select.setAttribute('data-previous', select.value);

                select.addEventListener('change', async (e) => {
                    const userId = e.target.getAttribute('data-id');
                    const roleId = e.target.value;
                    const previousRole = e.target.getAttribute('data-previous');
                    const roleName = e.target.options[e.target.selectedIndex].text;

                    // ⚡ Demande de confirmation
                    if (!confirm(`Voulez-vous vraiment attribuer le rôle "${roleName.toUpperCase()}" à cet utilisateur ?\nSes droits seront modifiés immédiatement.`)) {
                        e.target.value = previousRole; // Annulation visuelle
                        return;
                    }

                    try {
                        const res = await fetch(`/api/users/${userId}/role`, {
                            method: 'PUT',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ role_id: roleId })
                        });
                        const data = await res.json();
                        if (res.ok) {
                            e.target.setAttribute('data-previous', roleId); // Mise à jour de la mémoire
                            appCore.showToast(data.message);
                        } else {
                            throw new Error(data.error);
                        }
                    } catch (err) {
                        e.target.value = previousRole; // Annulation visuelle en cas d'erreur
                        appCore.showToast(err.message, true);
                    }
                });
            });

            // Écouteurs Modération
            document.querySelectorAll('.toggle-ban-btn').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    const userId = e.currentTarget.getAttribute('data-id');
                    const isBanning = e.currentTarget.getAttribute('data-action') === 'ban';
                    if (isBanning && !confirm(appCore.i18n.t('users.confirm_ban'))) return;
                    await toggleBanStatus(userId, isBanning);
                });
            });

            document.querySelectorAll('.verify-user-btn').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    if (!confirm("Voulez-vous forcer la validation de cet utilisateur ?")) return;
                    try {
                        const res = await fetch(`/api/users/${e.currentTarget.getAttribute('data-id')}/verify`, { method: 'PUT' });
                        if (res.ok) { appCore.showToast("Compte validé !"); loadUsers(); }
                    } catch (err) { appCore.showToast("Erreur lors de la validation.", true); }
                });
            });

            document.querySelectorAll('.delete-user-btn').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    const username = e.currentTarget.getAttribute('data-username');
                    const userId = e.currentTarget.getAttribute('data-id');
                    if (!confirm(`ATTENTION : Vous allez supprimer DÉFINITIVEMENT @${username}.\nToutes ses données seront détruites.\n\nContinuer ?`)) return;

                    const step2 = prompt(`Pour confirmer, veuillez retaper le pseudonyme de l'utilisateur : ${username}`);
                    if (step2 !== username) return appCore.showToast("Suppression annulée : le pseudo saisi est incorrect.", true);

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
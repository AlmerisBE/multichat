document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady;

    const tbody = document.getElementById('matrix-tbody');
    const availablePermissions = ['view_users', 'ban_users', 'view_analytics', 'premium_features', 'basic_features'];

    function escapeHtml(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    async function loadMatrix() {
        try {
            const res = await fetch('/api/superadmin/roles');
            if (!res.ok) throw new Error("Accès refusé ou erreur serveur.");
            const roles = await res.json();

            tbody.innerHTML = '';

            roles.forEach(role => {
                const tr = document.createElement('tr');
                tr.style.borderBottom = '1px solid rgba(255,255,255,0.05)';
                tr.style.height = '60px';

                let roleNameTd = `<td style="padding: 12px; font-weight: bold; color: #fff; text-transform: uppercase;">${escapeHtml(role.name)}`;
                if (role.name === 'super-admin') {
                    roleNameTd += ` <span style="font-size:0.7rem; background: rgba(0,255,204,0.1); color: var(--almeris-bright); padding: 2px 6px; border-radius:4px; margin-left:8px;">${appCore.i18n.t('superadmin.badge_system')}</span>`;
                }
                roleNameTd += `</td>`;

                let checkboxesTd = '';
                if (role.permissions.includes('*')) {
                    availablePermissions.forEach(() => {
                        checkboxesTd += `<td style="text-align: center; padding: 12px;"><input type="checkbox" checked disabled style="accent-color: var(--almeris-bright); transform: scale(1.3);"></td>`;
                    });
                    checkboxesTd += `<td style="padding: 12px; text-align: center;"><span style="color: var(--text-muted); font-size: 0.8rem; font-style: italic;">${appCore.i18n.t('superadmin.action_untouchable')}</span></td>`;
                } else {
                    availablePermissions.forEach(perm => {
                        const isChecked = role.permissions.includes(perm) ? 'checked' : '';
                        checkboxesTd += `
                            <td style="text-align: center; padding: 12px;">
                                <input type="checkbox" data-role-id="${role.id}" data-perm="${perm}" ${isChecked} style="accent-color: #9a22b8; transform: scale(1.3); cursor: pointer;">
                            </td>`;
                    });

                    checkboxesTd += `
                        <td style="padding: 12px; text-align: center;">
                            <button class="submit-btn save-role-btn" data-role-id="${role.id}" 
                                title="${escapeHtml(appCore.i18n.t('superadmin.btn_save'))}"
                                style="padding: 6px 10px; font-size: 1rem; margin: 0 auto; display: block; background: rgba(154,34,184,0.2); border-color: rgba(154,34,184,0.4);">
                                <i class="bi bi-floppy-fill"></i>
                            </button>
                        </td>`;
                }

                tr.innerHTML = roleNameTd + checkboxesTd;
                tbody.appendChild(tr);
            });

            document.querySelectorAll('.save-role-btn').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    await saveRolePermissions(e.currentTarget.getAttribute('data-role-id'));
                });
            });

        } catch (e) { appCore.showToast(e.message, true); }
    }

    async function saveRolePermissions(roleId) {
        const checkboxes = document.querySelectorAll(`input[data-role-id="${roleId}"]`);
        const updatedPermissions = [];

        checkboxes.forEach(cb => {
            if (cb.checked) updatedPermissions.push(cb.getAttribute('data-perm'));
        });

        try {
            const res = await fetch(`/api/superadmin/roles/${roleId}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ permissions: updatedPermissions })
            });

            if (res.ok) {
                // ⚡ Traduction du Toast
                appCore.showToast(appCore.i18n.t('global.toast_save_success'));
            } else {
                const data = await res.json();
                throw new Error(data.error || appCore.i18n.t('global.error'));
            }
        } catch (e) {
            appCore.showToast(e.message, true);
        }
    }

    loadMatrix();
});
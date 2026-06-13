document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady;

    const tbody = document.getElementById('matrix-tbody');
    
    // La liste exacte des permissions gérées par le système
    const availablePermissions = [
        'view_users',
        'ban_users',
        'view_analytics',
        'premium_features',
        'basic_features'
    ];

    // 1. Charger et dessiner la matrice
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

                // Colonne : Nom du Rôle
                let roleNameTd = `<td style="padding: 12px; font-weight: bold; color: #fff; text-transform: uppercase;">${role.name}`;
                if (role.name === 'super-admin') {
                    roleNameTd += ` <span style="font-size:0.7rem; background: rgba(0,255,204,0.1); color: var(--almeris-bright); padding: 2px 6px; border-radius:4px; margin-left:8px;">Système</span>`;
                }
                roleNameTd += `</td>`;

                let checkboxesTd = '';
                
                // Si c'est le super-admin, on fige les cases cochées
                if (role.permissions.includes('*')) {
                    availablePermissions.forEach(() => {
                        checkboxesTd += `<td style="text-align: center; padding: 12px;"><input type="checkbox" checked disabled style="accent-color: var(--almeris-bright); transform: scale(1.3);"></td>`;
                    });
                    checkboxesTd += `<td style="padding: 12px; text-align: center;"><span style="color: var(--text-muted); font-size: 0.8rem; font-style: italic;">${appCore.i18n.t('superadmin.action_untouchable')}</span></td>`;
                } else {
                    // Pour les autres, on génère des checkboxes interactives
                    availablePermissions.forEach(perm => {
                        const isChecked = role.permissions.includes(perm) ? 'checked' : '';
                        checkboxesTd += `
                        <td style="padding: 12px; text-align: center;">
                            <button class="submit-btn save-role-btn" data-role-id="${role.id}" style="padding: 6px 12px; font-size: 0.8rem; margin: 0; background: rgba(154,34,184,0.2); border-color: rgba(154,34,184,0.4);">
                                ${appCore.i18n.t('superadmin.btn_save')}
                            </button>
                        </td>`;
                    });

                    // Bouton de sauvegarde de la ligne
                    checkboxesTd += `
                        <td style="padding: 12px; text-align: center;">
                            <button class="submit-btn save-role-btn" data-role-id="${role.id}" style="padding: 6px 12px; font-size: 0.8rem; margin: 0; background: rgba(154,34,184,0.2); border-color: rgba(154,34,184,0.4);">
                                ${appCore.i18n.t('superadmin.btn_save')}
                            </button>
                        </td>`;
                }

                tr.innerHTML = roleNameTd + checkboxesTd;
                tbody.appendChild(tr);
            });

            // Lier les événements de sauvegarde
            document.querySelectorAll('.save-role-btn').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    await saveRolePermissions(e.target.getAttribute('data-role-id'));
                });
            });

        } catch (e) {
            appCore.showToast(e.message, true);
        }
    }

    // 2. Sauvegarder la ligne
    async function saveRolePermissions(roleId) {
        const checkboxes = document.querySelectorAll(`input[data-role-id="${roleId}"]`);
        const updatedPermissions = [];

        // On collecte toutes les cases cochées de la ligne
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
                appCore.showToast("Droits d'accès mis à jour avec succès !");
            } else {
                const data = await res.json();
                throw new Error(data.error || "Échec de la sauvegarde.");
            }
        } catch (e) {
            appCore.showToast(e.message, true);
        }
    }

    loadMatrix();
});
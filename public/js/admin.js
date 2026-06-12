document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady;

    const tbody = document.getElementById('users-tbody');

    // 1. Charger et dessiner la liste
    async function loadUsers() {
        try {
            const res = await fetch('/api/admin/users');
            if (!res.ok) throw new Error("Accès refusé ou erreur serveur.");
            const users = await res.json();

            tbody.innerHTML = '';

            users.forEach(user => {
                const tr = document.createElement('tr');
                tr.style.borderBottom = '1px solid rgba(255,255,255,0.05)';
                tr.style.height = '60px';
                
                // Colorisation selon le statut
                if (user.is_banned === 1) {
                    tr.style.backgroundColor = 'rgba(230, 33, 23, 0.05)';
                }

                // Formatage des dates. Utilisation de navigator.language pour s'adapter localement
                const date = new Date(user.created_at).toLocaleDateString(navigator.language, { 
                    day: '2-digit', 
                    month: '2-digit', 
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit'
                });

                // Formatage du contact masqué
                const emailHtml = user.email ? `<div>✉️ ${user.email}</div>` : '';
                const phoneHtml = user.phone ? `<div>📞 ${user.phone}</div>` : '';
                const contactHtml = emailHtml || phoneHtml ? `${emailHtml}${phoneHtml}` : '<span style="color: gray; font-style: italic;">Non renseigné</span>';

                // Badges de statut
                const statusHtml = user.is_banned === 1 
                    ? `<span style="background: rgba(230,33,23,0.2); color: #ff4d4d; padding: 4px 8px; border-radius: 4px; font-size: 0.8rem; font-weight: bold;">Banni</span>`
                    : `<span style="background: rgba(0,255,204,0.1); color: #00ffcc; padding: 4px 8px; border-radius: 4px; font-size: 0.8rem; font-weight: bold;">Actif</span>`;

                // Bouton d'action dynamique
                let actionBtnHtml = '';
                if (user.id === 1 || user.role_name === 'super-admin') {
                    actionBtnHtml = `<span style="color: gray; font-style: italic; font-size: 0.8rem;">Intouchable</span>`;
                } else if (user.is_banned === 1) {
                    actionBtnHtml = `<button class="submit-btn toggle-ban-btn" data-id="${user.id}" data-action="unban" style="margin:0; padding: 6px 12px; font-size: 0.8rem; background: transparent; border: 1px solid #00ffcc; color: #00ffcc;">Réhabiliter</button>`;
                } else {
                    actionBtnHtml = `<button class="submit-btn toggle-ban-btn" data-id="${user.id}" data-action="ban" style="margin:0; padding: 6px 12px; font-size: 0.8rem; background: rgba(230,33,23,0.1); border-color: rgba(230,33,23,0.4); color: #ff4d4d;">Bannir</button>`;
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

            // Lier les événements aux boutons
            document.querySelectorAll('.toggle-ban-btn').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    const userId = e.target.getAttribute('data-id');
                    const isBanning = e.target.getAttribute('data-action') === 'ban';
                    
                    if (isBanning && !confirm("Voulez-vous vraiment bannir cet utilisateur ? Ses flux seront coupés.")) return;
                    
                    await toggleBanStatus(userId, isBanning);
                });
            });

        } catch (e) {
            appCore.showToast(e.message, true);
        }
    }

    // 2. Actionner le bannissement
    async function toggleBanStatus(userId, isBanned) {
        try {
            const res = await fetch(`/api/admin/users/${userId}/ban`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ is_banned: isBanned })
            });

            const data = await res.json();
            
            if (res.ok) {
                appCore.showToast(data.message);
                loadUsers(); // On rafraîchit le tableau
            } else {
                throw new Error(data.error || "Échec de l'opération.");
            }
        } catch (e) {
            appCore.showToast(e.message, true);
        }
    }

    loadUsers();
});
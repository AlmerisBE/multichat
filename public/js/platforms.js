document.addEventListener("DOMContentLoaded", async () => {
    const platforms = ['twitch', 'youtube'];

    for (const p of platforms) {
        await refreshPlatformRow(p);
    }
});

/**
 * Interroge l'état matériel et OAuth pour mettre à jour l'UI d'une ligne
 */
async function refreshPlatformRow(platform) {
    const statusBadge = document.getElementById(`status-${platform}`);
    const toggleInput = document.getElementById(`toggle-${platform}`);
    const actionBtn = document.getElementById(`auth-btn-${platform}`);

    try {
        // 1. Appel d'une API d'état que nous allons ajouter à RouterManager
        const response = await fetch(`/api/platforms/status/${platform}`);
        const data = await response.json();

        if (data.hasTokens) {
            // ÉTAT : Connecté
            statusBadge.textContent = "Associé";
            statusBadge.className = "status-indicator-badge status-connected";
            
            toggleInput.disabled = false;
            toggleInput.checked = data.isEnabled;

            actionBtn.textContent = "Réinitialiser / Dissocier";
            actionBtn.className = "action-link-btn btn-link-purge";
            actionBtn.href = `/auth/${platform}/force`; // Route de purge du BaseOAuthPlatform
        } else {
            // ÉTAT : Déconnecté
            statusBadge.textContent = "Inactif";
            statusBadge.className = "status-indicator-badge status-disconnected";
            
            toggleInput.disabled = true;
            toggleInput.checked = false;

            actionBtn.textContent = "Associer mon compte";
            actionBtn.className = "action-link-btn btn-link-connect";
            actionBtn.href = `/api/platforms/auth-url/${platform}`; // Route d'obtention de l'URL OAuth
            actionBtn.setAttribute('target', '_blank');
        }

        // Câblage de l'interrupteur RGPD (uniquement au premier chargement ou si actif)
        if (!toggleInput.dataset.wired) {
            toggleInput.dataset.wired = "true";
            toggleInput.addEventListener('change', async (e) => {
                try {
                    const toggleResponse = await fetch('/api/platforms/toggle', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ platform, enabled: e.target.checked })
                    });
                    if (!toggleResponse.ok) throw new Error("Impossible de changer le statut");
                } catch (err) {
                    console.error(err);
                    e.target.checked = !e.target.checked; // Rollback visuel en cas d'erreur
                }
            });
        }

    } catch (err) {
        console.error(`[UI-Platforms] Erreur d'analyse sur ${platform} :`, err.message);
    }
}
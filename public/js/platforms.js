document.addEventListener("DOMContentLoaded", async () => {
    // ⚡ On attend que AppCore ait fini de télécharger le Manifeste depuis le serveur
    await appCore.isReady;

    const grid = document.getElementById('platform-grid');
    const template = document.getElementById('platform-card-template');

    // ⚡ BOUCLE AGNOSTIQUE : On itère sur le dictionnaire fourni par le backend
    for (const [platformId, config] of Object.entries(appCore.platforms)) {
        
        // 1. Clonage du squelette HTML
        const clone = document.importNode(template.content, true);
        const card = clone.querySelector('.platform-manage-card');
        
        // 2. Injection de la charte graphique et des textes
        card.id = `card-${platformId}`;
        card.querySelector('.platform-name').textContent = config.displayName;
        
        const icon = card.querySelector('.platform-icon');
        icon.classList.add(config.icon);
        icon.style.backgroundColor = config.color;

        // 3. Assignation des IDs uniques vitaux pour la mécanique de rafraîchissement
        card.querySelector('.platform-status').id = `status-${platformId}`;
        card.querySelector('.platform-toggle').id = `toggle-${platformId}`;
        card.querySelector('.platform-auth-btn').id = `auth-btn-${platformId}`;
        card.querySelector('.platform-disconnect-btn').id = `disconnect-btn-${platformId}`;

        // 4. Ajout au DOM
        grid.appendChild(clone);

        // 5. Lancement de la vérification OAuth pour cette plateforme spécifique
        await refreshPlatformRow(platformId);
    }
});

/**
 * ⚡ Fonction globale utilisée par la Pop-up (oauth-success.html) pour actualiser la page parente
 */
window.refreshPlatformRow = async function (platform) {
    const statusBadge = document.getElementById(`status-${platform}`);
    const toggleInput = document.getElementById(`toggle-${platform}`);
    const authBtn = document.getElementById(`auth-btn-${platform}`);
    const disconnectBtn = document.getElementById(`disconnect-btn-${platform}`);

    try {
        const response = await fetch(`/api/platforms/status/${platform}`);
        const data = await response.json();

        if (data.hasTokens) {
            statusBadge.textContent = "Associé";
            statusBadge.className = "status-indicator-badge status-connected";
            
            toggleInput.disabled = false;
            toggleInput.checked = data.isEnabled;

            authBtn.textContent = "Actualiser la liaison";
            authBtn.onclick = () => openOAuthPopup(platform);
            
            disconnectBtn.classList.remove('hidden');
            disconnectBtn.onclick = () => disconnectPlatform(platform);
        } else {
            statusBadge.textContent = "Inactif";
            statusBadge.className = "status-indicator-badge status-disconnected";
            
            toggleInput.disabled = true;
            toggleInput.checked = false;

            authBtn.textContent = "Associer mon compte";
            authBtn.onclick = () => openOAuthPopup(platform);
            
            disconnectBtn.classList.add('hidden');
        }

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
                    e.target.checked = !e.target.checked; 
                }
            });
        }
    } catch (err) {
        console.error(`[UI-Platforms] Erreur d'analyse sur ${platform} :`, err.message);
    }
}

/**
 * ⚡ Ouvre le flux OAuth dans une pop-up élégante centrée
 */
function openOAuthPopup(platform) {
    const width = 500;
    const height = 700;
    const left = (window.innerWidth / 2) - (width / 2) + window.screenX;
    const top = (window.innerHeight / 2) - (height / 2) + window.screenY;
    
    window.open(
        `/api/platforms/auth-url/${platform}`, 
        'OAuth', 
        `width=${width},height=${height},top=${top},left=${left},toolbar=no,menubar=no,scrollbars=yes,resizable=yes`
    );
}

/**
 * ⚡ Supprime purement les identifiants via l'API REST
 */
async function disconnectPlatform(platform) {
    if (!confirm(`Êtes-vous sûr de vouloir déconnecter et oublier Focal sur ${platform.toUpperCase()} ?`)) return;
    
    try {
        const response = await fetch(`/api/platforms/${platform}`, { method: 'DELETE' });
        if (response.ok) {
            appCore.showToast(`Liaison ${platform.toUpperCase()} supprimée.`);
            refreshPlatformRow(platform); // Rafraîchissement visuel instantané
        }
    } catch (e) {
        console.error("Erreur de déconnexion", e);
    }
}
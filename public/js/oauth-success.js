// public/js/oauth-success.js

document.addEventListener('DOMContentLoaded', () => {
    const pathParts = window.location.pathname.split('/');
    const platformName = pathParts[2];
    
    if (platformName) {
        document.getElementById('platform-title').textContent = `🔑 Liaison ${platformName.toUpperCase()} Réussie !`;
    }

    // Le backend de Focal a déjà fini son travail, on donne l'ordre à la page parente de s'actualiser et on se suicide.
    if (window.opener && !window.opener.closed) {
        if (typeof window.opener.refreshPlatformRow === 'function') {
            window.opener.refreshPlatformRow(platformName);
            window.opener.appCore.showToast(`Liaison ${platformName.toUpperCase()} actualisée avec succès !`);
        } else {
            window.opener.location.reload();
        }
    }
    
    // Fermeture automatique instantanée (seul un onglet ouvert via window.open() a le droit d'exécuter cette commande)
    window.close();
});
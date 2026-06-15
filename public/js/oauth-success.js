// public/js/oauth-success.js

document.addEventListener('DOMContentLoaded', () => {
    const pathParts = window.location.pathname.split('/');
    const platformName = pathParts[2];
    
    // ⚡ TRADUCTION DE LA POP-UP DEPUIS LA PAGE PARENTE
    if (window.opener && !window.opener.closed && window.opener.appCore) {
        const i18n = window.opener.appCore.i18n;
        
        if (platformName) {
            document.getElementById('platform-title').textContent = i18n.t('platforms.oauth_success_title').replace('{platform}', platformName.toUpperCase());
        }
        
        document.getElementById('platform-desc').textContent = i18n.t('platforms.oauth_success_desc');
        document.getElementById('platform-loader').innerHTML = `🔄 ${i18n.t('platforms.oauth_success_loader')}`;
        
        if (typeof window.opener.refreshPlatformRow === 'function') {
            window.opener.refreshPlatformRow(platformName);
            window.opener.appCore.showToast(i18n.t('platforms.toast_connect_success').replace('{platform}', platformName.toUpperCase()));
        } else {
            window.opener.location.reload();
        }
    }
    
    setTimeout(() => window.close(), 1500); // Petit délai pour laisser l'utilisateur lire le succès
});
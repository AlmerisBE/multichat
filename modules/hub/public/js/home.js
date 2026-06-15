// public/js/home.js

document.addEventListener('DOMContentLoaded', async () => {
    // ⚡ On s'assure qu'AppCore a terminé son initialisation et téléchargé le Manifeste
    await appCore.isReady;

    const grid = document.getElementById('hub-grid');
    const template = document.getElementById('hub-card-template');

    if (appCore.uiManifest && grid && template) {
        appCore.uiManifest.forEach(item => {
            if (item.hideCard) return; 
            
            const clone = document.importNode(template.content, true);
            const card = clone.querySelector('.hub-card');
            card.href = item.path;
            
            // ⚡ TRADUCTION DYNAMIQUE DES CARTES
            const linkKey = `nav.link_${item.id.toLowerCase().replace(/-/g, '_')}`;
            const descKey = `home.desc_${item.id.toLowerCase().replace(/-/g, '_')}`;
            
            let actionBtnText = appCore.i18n.t('home.action_open');
            if (item.id === 'player-admin' || item.id === 'platforms') actionBtnText = appCore.i18n.t('home.action_manage');
            if (item.id === 'analytics_sessions' || item.id === 'analytics_time') actionBtnText = appCore.i18n.t('home.action_reports');
            if (item.id === 'admin' || item.id === 'superadmin') actionBtnText = appCore.i18n.t('home.action_view');
            if (item.id === 'analytics_retention' || item.id === 'analytics_velocity' || item.id === 'analytics_conversion') actionBtnText = appCore.i18n.t('home.action_analyze');
            if (item.id === 'sessions_manager') actionBtnText = appCore.i18n.t('home.action_manage_data');
            
            card.querySelector('.card-title').textContent = `${item.icon} ${appCore.i18n.t(linkKey)}`;
            card.querySelector('.card-desc').textContent = appCore.i18n.t(descKey);
            card.querySelector('.card-action').textContent = actionBtnText;
            
            grid.appendChild(clone);
        });
    }
});
document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady;

    const container = document.getElementById('hub-container');
    const template = document.getElementById('hub-card-template');

    // Éléments de la modale
    const modalOverlay = document.getElementById('upgrade-modal-overlay');
    const modalFeatureName = document.getElementById('upgrade-feature-name');
    const modalCloseBtn = document.getElementById('close-upgrade-modal');

    // ⚡ 1. Récupération des permissions de l'utilisateur actif
    let userPerms = [];
    let isSuperAdmin = false;
    try {
        const permsRes = await fetch('/api/auth/permissions');
        const rbacData = await permsRes.json();
        userPerms = rbacData.permissions || [];
        isSuperAdmin = userPerms.includes('*');
    } catch (e) {
        console.error("Erreur lors de la récupération des permissions :", e);
    }

    if (appCore.uiManifest && container && template) {
        container.innerHTML = '';
        const visibleItems = appCore.uiManifest.filter(item => !item.hideCard);
        const categoryMap = new Map();
        categoryMap.set('root', 0);

        visibleItems.forEach(item => {
            const cat = item.category || 'root';
            const weight = item.categoryOrder !== undefined ? item.categoryOrder : 50;
            if (!categoryMap.has(cat)) categoryMap.set(cat, weight);
            else categoryMap.set(cat, Math.min(categoryMap.get(cat), weight));
        });

        const categories = Array.from(categoryMap.keys()).sort((catA, catB) => {
            const weightA = categoryMap.get(catA);
            const weightB = categoryMap.get(catB);
            if (weightA !== weightB) return weightA - weightB;
            return catA.localeCompare(catB, appCore.i18n.locale, { sensitivity: 'base' });
        });

        categories.forEach(cat => {
            const items = visibleItems.filter(i => (i.category || 'root') === cat).sort((a, b) => a.order - b.order);

            if (items.length > 0) {
                if (cat !== 'root') {
                    const catHeader = document.createElement('h2');
                    catHeader.style.cssText = "margin: 40px 0 15px 0; font-size: 1.1rem; color: var(--almeris-bright); text-transform: uppercase; border-bottom: 1px solid var(--border-subtle); padding-bottom: 8px;";
                    const catKey = `nav.cat_${cat.toLowerCase().replace(/ /g, '_').replace(/é/g, 'e')}`;
                    const translatedCat = appCore.i18n.t(catKey) !== `[${catKey}]` ? appCore.i18n.t(catKey) : cat;
                    catHeader.innerHTML = `<i class="bi bi-folder2-open" style="margin-right: 8px;"></i> ${translatedCat}`;
                    container.appendChild(catHeader);
                }

                const grid = document.createElement('div');
                grid.className = 'hub-grid';
                grid.style.marginTop = '0';
                container.appendChild(grid);

                items.forEach(item => {
                    const clone = document.importNode(template.content, true);
                    const card = clone.querySelector('.hub-card');

                    // ⚡ 2. Vérification de l'autorisation
                    const isAuthorized = isSuperAdmin || !item.requiredPermission || userPerms.includes(item.requiredPermission);

                    const linkKey = `nav.link_${item.id.toLowerCase().replace(/-/g, '_')}`;
                    const descKey = `home.desc_${item.id.toLowerCase().replace(/-/g, '_')}`;
                    const translatedName = appCore.i18n.t(linkKey) !== `[${linkKey}]` ? appCore.i18n.t(linkKey) : item.name;

                    if (isAuthorized) {
                        // Comportement normal
                        card.href = item.path;
                    } else {
                        // ⚡ 3. Comportement Verrouillé
                        card.href = "#";
                        card.classList.add('locked-card');

                        const lockIcon = document.createElement('div');
                        lockIcon.className = 'lock-indicator';
                        lockIcon.innerHTML = '<i class="bi bi-lock-fill"></i>';
                        card.appendChild(lockIcon);

                        card.addEventListener('click', (e) => {
                            e.preventDefault();
                            modalFeatureName.textContent = translatedName;
                            modalOverlay.classList.add('active');
                        });
                    }

                    let actionBtnText = appCore.i18n.t('home.action_open');

                    // Si verrouillé, on force le texte du bouton
                    if (!isAuthorized) {
                        actionBtnText = "🔒 Débloquer"; // (Vous pourrez ajouter ça à i18n plus tard)
                    } else {
                        if (['player-admin', 'platforms'].includes(item.id)) actionBtnText = appCore.i18n.t('home.action_manage');
                        if (['analytics_sessions', 'analytics_time'].includes(item.id)) actionBtnText = appCore.i18n.t('home.action_reports');
                        if (['users', 'superadmin'].includes(item.id)) actionBtnText = appCore.i18n.t('home.action_view');
                        if (['analytics_retention', 'analytics_velocity', 'analytics_conversion'].includes(item.id)) actionBtnText = appCore.i18n.t('home.action_analyze');
                        if (item.id === 'sessions_manager') actionBtnText = appCore.i18n.t('home.action_manage_data');
                    }

                    card.querySelector('.card-title').textContent = `${item.icon} ${translatedName}`;
                    card.querySelector('.card-desc').textContent = appCore.i18n.t(descKey) !== `[${descKey}]` ? appCore.i18n.t(descKey) : item.description || '';
                    card.querySelector('.card-action').textContent = actionBtnText;

                    grid.appendChild(clone);
                });
            }
        });
    }

    // Gestion de la fermeture de la modale
    if (modalCloseBtn && modalOverlay) {
        modalCloseBtn.addEventListener('click', () => modalOverlay.classList.remove('active'));
        modalOverlay.addEventListener('click', (e) => {
            if (e.target === modalOverlay) modalOverlay.classList.remove('active');
        });
    }
});
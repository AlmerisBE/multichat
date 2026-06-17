// public/js/home.js

document.addEventListener('DOMContentLoaded', async () => {
    // ⚡ On s'assure qu'AppCore a terminé son initialisation et téléchargé le Manifeste
    await appCore.isReady;

    const container = document.getElementById('hub-container');
    const template = document.getElementById('hub-card-template');

    if (appCore.uiManifest && container && template) {
        container.innerHTML = ''; // Sécurité : on vide le conteneur

        // 1. On filtre les cartes visibles
        const visibleItems = appCore.uiManifest.filter(item => !item.hideCard);

        // 2. Extraction dynamique et pondération des catégories (Même logique que AppCore)
        const categoryMap = new Map();

        // La catégorie "root" (sans nom) a la priorité absolue
        categoryMap.set('root', 0);

        visibleItems.forEach(item => {
            const cat = item.category || 'root';
            const weight = item.categoryOrder !== undefined ? item.categoryOrder : 50;

            if (!categoryMap.has(cat)) {
                categoryMap.set(cat, weight);
            } else {
                categoryMap.set(cat, Math.min(categoryMap.get(cat), weight));
            }
        });

        // Tri des catégories : Poids (croissant) puis Ordre Alphabétique FR
        const categories = Array.from(categoryMap.keys()).sort((catA, catB) => {
            const weightA = categoryMap.get(catA);
            const weightB = categoryMap.get(catB);

            if (weightA !== weightB) return weightA - weightB;
            return catA.localeCompare(catB, appCore.i18n.locale, { sensitivity: 'base' });
        });

        // 3. Rendu par catégorie
        categories.forEach(cat => {
            // On récupère les items de cette catégorie, triés par leur ordre défini
            const items = visibleItems.filter(i => (i.category || 'root') === cat).sort((a, b) => a.order - b.order);

            if (items.length > 0) {
                // Création de l'en-tête de catégorie (sauf pour "root")
                if (cat !== 'root') {
                    const catHeader = document.createElement('h2');
                    catHeader.style.cssText = "margin: 40px 0 15px 0; font-size: 1.1rem; color: var(--almeris-bright); text-transform: uppercase; border-bottom: 1px solid var(--border-subtle); padding-bottom: 8px;";

                    // Traduction du nom de la catégorie
                    const catKey = `nav.cat_${cat.toLowerCase().replace(/ /g, '_').replace(/é/g, 'e')}`;
                    const translatedCat = appCore.i18n.t(catKey) !== `[${catKey}]` ? appCore.i18n.t(catKey) : cat;

                    catHeader.innerHTML = `<i class="bi bi-folder2-open" style="margin-right: 8px;"></i> ${translatedCat}`;
                    container.appendChild(catHeader);
                }

                // Création de la grille pour cette catégorie
                const grid = document.createElement('div');
                grid.className = 'hub-grid';
                grid.style.marginTop = '0'; // On annule le margin-top par défaut car on a déjà l'en-tête
                container.appendChild(grid);

                // Injection des cartes dans la grille
                items.forEach(item => {
                    const clone = document.importNode(template.content, true);
                    const card = clone.querySelector('.hub-card');
                    card.href = item.path;

                    // Traduction dynamique
                    const linkKey = `nav.link_${item.id.toLowerCase().replace(/-/g, '_')}`;
                    const descKey = `home.desc_${item.id.toLowerCase().replace(/-/g, '_')}`;

                    // Détermination du libellé du bouton d'action
                    let actionBtnText = appCore.i18n.t('home.action_open');
                    if (['player-admin', 'platforms'].includes(item.id)) actionBtnText = appCore.i18n.t('home.action_manage');
                    if (['analytics_sessions', 'analytics_time'].includes(item.id)) actionBtnText = appCore.i18n.t('home.action_reports');
                    if (['users', 'superadmin'].includes(item.id)) actionBtnText = appCore.i18n.t('home.action_view');
                    if (['analytics_retention', 'analytics_velocity', 'analytics_conversion'].includes(item.id)) actionBtnText = appCore.i18n.t('home.action_analyze');
                    if (item.id === 'sessions_manager') actionBtnText = appCore.i18n.t('home.action_manage_data');

                    // Remplissage avec fallback sur le manifeste si la traduction manque
                    card.querySelector('.card-title').textContent = `${item.icon} ${appCore.i18n.t(linkKey) !== `[${linkKey}]` ? appCore.i18n.t(linkKey) : item.name}`;
                    card.querySelector('.card-desc').textContent = appCore.i18n.t(descKey) !== `[${descKey}]` ? appCore.i18n.t(descKey) : item.description || '';
                    card.querySelector('.card-action').textContent = actionBtnText;

                    grid.appendChild(clone);
                });
            }
        });
    }
});
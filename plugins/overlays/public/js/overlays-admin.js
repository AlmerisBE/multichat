document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady;

    const form = document.getElementById('create-overlay-form');
    const listContainer = document.getElementById('overlay-list');
    const cardTemplate = document.getElementById('overlay-card-template');

    // Éléments du Modal
    const modal = document.getElementById('config-modal');
    const closeModalBtn = document.getElementById('close-modal-btn');
    const templateSelect = document.getElementById('modal-template-select');
    const dynamicFieldsContainer = document.getElementById('dynamic-fields-container');
    const dynamicForm = document.getElementById('dynamic-config-form');

    let availableTemplates = [];
    let availablePlaylists = [];
    let widgetKey = '';
    let currentOverlayId = null;

    // 1. Chargement initial des ressources
    async function init() {
        try {
            // On récupère en parallèle : Les Overlays de l'utilisateur, les Modèles, et les Régies OBS
            const [overlaysRes, tplRes, plRes, keyRes] = await Promise.all([
                fetch('/api/overlays'),
                fetch('/api/overlays/templates'),
                fetch('/api/players'),
                fetch('/api/profile/widget-key')
            ]);

            const overlays = await overlaysRes.json();
            availableTemplates = await tplRes.json();
            availablePlaylists = await plRes.json();

            const keyData = await keyRes.json();
            widgetKey = keyData.key;

            renderOverlays(overlays);
        } catch (err) { console.error("Erreur d'initialisation :", err); }
    }

    // 2. Création d'un nouvel écran (Inchangé)
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = document.getElementById('overlay-name').value;
        const type = document.getElementById('overlay-type').value;

        try {
            const res = await fetch('/api/overlays', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name, type })
            });
            if (!res.ok) throw new Error("Erreur de création.");
            form.reset();
            appCore.showToast(appCore.i18n.t('global.toast_save_success'));
            init(); // Recharge tout
        } catch (err) { appCore.showToast(err.message, true); }
    });

    // 3. Rendu de la liste
    function renderOverlays(overlays) {
        listContainer.innerHTML = '';
        if (overlays.length === 0) {
            listContainer.innerHTML = `<p style="text-align: center; color: rgba(255,255,255,0.3);">${appCore.i18n.t('overlays.empty_list')}</p>`;
            return;
        }

        overlays.forEach(overlay => {
            const clone = document.importNode(cardTemplate.content, true);
            clone.querySelector('.card-name').textContent = overlay.name;
            clone.querySelector('.card-type').textContent = appCore.i18n.t(`overlays.type_${overlay.type}`);

            // Construction de l'URL publique pour OBS
            const widgetUrl = `${window.location.origin}/widget/overlay/${overlay.uuid}?key=${widgetKey}`;
            const urlInput = clone.querySelector('.url-input');
            urlInput.value = widgetUrl;

            // Câblage du bouton Copier avec effet visuel
            const copyBtn = clone.querySelector('.btn-copy');
            copyBtn.addEventListener('click', () => {
                // Copie (avec fallback pour les navigateurs stricts)
                if (navigator.clipboard) navigator.clipboard.writeText(widgetUrl);
                else { urlInput.select(); document.execCommand('copy'); }

                // Retour visuel
                copyBtn.textContent = "Copié !";
                copyBtn.style.background = '#00ffcc';
                copyBtn.style.color = '#000';
                setTimeout(() => {
                    copyBtn.textContent = "Copier le lien";
                    copyBtn.removeAttribute('style');
                }, 2000);
            });

            // Bouton Configurer (Ouvre l'éditeur dans un nouvel onglet)
            clone.querySelector('.btn-config').addEventListener('click', () => {
                window.open(`/overlay-editor/${overlay.id}`, '_blank');
            });

            // Bouton Supprimer
            clone.querySelector('.btn-delete-config').addEventListener('click', async () => {
                if (confirm(appCore.i18n.t('overlays.confirm_delete').replace('{name}', overlay.name))) {
                    await fetch(`/api/overlays/${overlay.id}`, { method: 'DELETE' });
                    init();
                }
            });

            listContainer.appendChild(clone);
        });
    }

    init();
});
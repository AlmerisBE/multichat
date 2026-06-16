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
    let currentOverlayId = null;

    // 1. Chargement initial des ressources
    async function init() {
        try {
            // On récupère en parallèle : Les Overlays de l'utilisateur, les Modèles, et les Régies OBS
            const [overlaysRes, tplRes, plRes] = await Promise.all([
                fetch('/api/overlays'),
                fetch('/api/overlays/templates'),
                fetch('/api/players')
            ]);

            const overlays = await overlaysRes.json();
            availableTemplates = await tplRes.json();
            availablePlaylists = await plRes.json();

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
            const widgetUrl = `${window.location.origin}/widget/overlay/${overlay.uuid}`;
            clone.querySelector('.url-input').value = widgetUrl;

            // Bouton Configurer
            clone.querySelector('.btn-config').addEventListener('click', () => openConfigModal(overlay));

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

    // 4. Ouverture du Modal et Génération Dynamique
    function openConfigModal(overlay) {
        currentOverlayId = overlay.id;
        document.getElementById('modal-title').textContent = `Configuration : ${overlay.name}`;

        let savedSettings = {};
        try { savedSettings = JSON.parse(overlay.settings_json || '{}'); } catch (e) { }

        // Remplir le menu déroulant des templates
        templateSelect.innerHTML = '<option value="">-- Aucun modèle sélectionné --</option>';
        availableTemplates.forEach(tpl => {
            // Optionnel : filtrer tpl.compatible_types.includes(overlay.type)
            const isSelected = overlay.template_name === tpl.id ? 'selected' : '';
            templateSelect.innerHTML += `<option value="${tpl.id}" ${isSelected}>${tpl.name}</option>`;
        });

        // Régénérer les champs si on change le template dans le select
        templateSelect.onchange = (e) => buildDynamicFields(e.target.value, savedSettings);

        // Construire les champs pour le template actuel
        buildDynamicFields(overlay.template_name, savedSettings);

        modal.classList.remove('hidden');
    }

    closeModalBtn.addEventListener('click', () => modal.classList.add('hidden'));

    // 5. Le Moteur de rendu HTML basé sur le manifest.json
    function buildDynamicFields(templateId, savedSettings) {
        dynamicFieldsContainer.innerHTML = '';
        if (!templateId) return;

        const template = availableTemplates.find(t => t.id === templateId);
        if (!template || !template.fields) return;

        template.fields.forEach(field => {
            const wrapper = document.createElement('div');
            wrapper.className = 'form-group';
            wrapper.style.marginBottom = '15px';

            const label = document.createElement('label');
            label.textContent = field.label;
            label.style.display = 'block';
            label.style.marginBottom = '5px';
            label.style.color = 'var(--text-pure)';
            label.style.fontSize = '0.9rem';
            wrapper.appendChild(label);

            const value = savedSettings[field.key] !== undefined ? savedSettings[field.key] : (field.default || '');

            if (field.type === 'text') {
                wrapper.innerHTML += `<input type="text" name="${field.key}" value="${value}" class="login-input" style="padding:10px;">`;
            }
            else if (field.type === 'color') {
                wrapper.innerHTML += `
                    <div style="display:flex; align-items:center; gap:10px;">
                        <input type="color" name="${field.key}" value="${value}" style="width:50px; height:40px; cursor:pointer; background:transparent; border:none;">
                        <span style="color:var(--text-muted); font-family:monospace;">${value}</span>
                    </div>`;
            }
            else if (field.type === 'playlist') {
                // Création d'un menu déroulant listant les Régies OBS existantes
                let selectHtml = `<select name="${field.key}" class="login-input" style="padding:10px;">`;
                selectHtml += `<option value="">-- Aucune régie branchée --</option>`;
                availablePlaylists.forEach(pl => {
                    const isSelected = value === pl.uuid ? 'selected' : '';
                    selectHtml += `<option value="${pl.uuid}" ${isSelected}>${pl.name}</option>`;
                });
                selectHtml += `</select>`;
                wrapper.innerHTML += selectHtml;
            }

            if (field.description) {
                wrapper.innerHTML += `<div style="font-size:0.8rem; color:gray; margin-top:4px;">${field.description}</div>`;
            }

            dynamicFieldsContainer.appendChild(wrapper);
        });
    }

    // 6. Sauvegarde des réglages dynamiques
    dynamicForm.addEventListener('submit', async (e) => {
        e.preventDefault();

        const templateName = templateSelect.value;
        const formData = new FormData(dynamicForm);
        const settings = {};

        // Extraction de toutes les valeurs des inputs dynamiques générés
        for (let [key, value] of formData.entries()) {
            settings[key] = value;
        }

        try {
            const res = await fetch(`/api/overlays/${currentOverlayId}/config`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ template_name: templateName, pack_name: 'default', settings })
            });

            if (!res.ok) throw new Error("Erreur de sauvegarde.");

            appCore.showToast(appCore.i18n.t('global.toast_save_success'));
            modal.classList.add('hidden');
            init(); // Rafraîchit les données en mémoire
        } catch (err) {
            appCore.showToast(err.message, true);
        }
    });

    init();
});
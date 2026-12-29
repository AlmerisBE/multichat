document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady;

    const overlayId = window.location.pathname.split('/').pop();
    const iframe = document.getElementById('preview-iframe');
    const container = document.getElementById('preview-container');
    const templateSelect = document.getElementById('template-select');
    const resolutionSelect = document.getElementById('resolution-select');
    const fieldsContainer = document.getElementById('dynamic-fields');
    const saveBtn = document.getElementById('save-btn');
    const copyLinkBtn = document.getElementById('copy-link-btn');

    let currentOverlay = null;
    let templates = [];
    let playlists = [];
    let liveSettings = {}; // L'état actuel des réglages
    let widgetKey = '';
    let previewWidth = 1920;
    let previewHeight = 1080;

    // 1. Redimensionnement intelligent de l'iframe pour l'adapter à l'écran
    function resizeIframe() {
        // ⚡ On applique d'abord les dimensions choisies
        iframe.style.width = previewWidth + 'px';
        iframe.style.height = previewHeight + 'px';

        // ⚡ On calcule l'échelle pour que ça rentre dans l'écran de l'utilisateur
        const scale = Math.min(container.clientWidth / previewWidth, container.clientHeight / previewHeight) * 0.95;
        iframe.style.transform = `scale(${scale})`;
    }
    window.addEventListener('resize', resizeIframe);

    // ⚡ On met à jour les dimensions quand l'utilisateur change la liste déroulante
    if (resolutionSelect) {
        resolutionSelect.addEventListener('change', (e) => {
            const [w, h] = e.target.value.split('x');
            previewWidth = parseInt(w, 10);
            previewHeight = parseInt(h, 10);
            resizeIframe();
        });
    }

    resizeIframe();

    // 2. Initialisation
    async function init() {
        try {
            const [overlayRes, tplRes, plRes, keyRes] = await Promise.all([
                fetch(`/api/overlays/item/${overlayId}`),
                fetch('/api/overlays/templates'),
                fetch('/api/players'),
                fetch('/api/profile/widget-key')
            ]);

            currentOverlay = await overlayRes.json();
            templates = await tplRes.json();
            playlists = await plRes.json();

            const keyData = await keyRes.json();
            widgetKey = keyData.key;

            document.getElementById('editor-title').textContent = `Studio d'Édition : ${currentOverlay.name}`;

            try { liveSettings = JSON.parse(currentOverlay.settings_json || '{}'); } catch (e) { }

            populateTemplateSelect();
            if (currentOverlay.template_name) {
                // On indique au backend que c'est une prévisualisation légitime
                iframe.src = `/widget/overlay/${currentOverlay.uuid}?preview=${currentOverlay.template_name}`;
                buildFields(currentOverlay.template_name);
            }
        } catch (e) { appCore.showToast(e.message, true); }
    }

    function populateTemplateSelect() {
        templateSelect.innerHTML = '<option value="">-- Choisir un modèle --</option>';

        templates.forEach(tpl => {
            const isSelected = currentOverlay.template_name === tpl.id ? 'selected' : '';

            // FILTRAGE DYNAMIQUE
            // On vérifie si le modèle est compatible avec le type de l'écran (ex: 'brb')
            // (Si le tableau compatible_types n'existe pas dans le JSON, on l'autorise par défaut)
            const isCompatible = !tpl.compatible_types || tpl.compatible_types.includes(currentOverlay.type);

            // On ajoute l'option si elle est compatible, OU si elle était déjà sélectionnée (rétrocompatibilité)
            if (isCompatible || isSelected) {
                const opt = document.createElement('option');
                opt.value = tpl.id;
                opt.textContent = tpl.name;
                if (isSelected) opt.selected = true;
                templateSelect.appendChild(opt);
            }
        });

        templateSelect.addEventListener('change', (e) => {
            currentOverlay.template_name = e.target.value;

            // On injecte le paramètre de prévisualisation dans l'URL
            if (e.target.value) {
                iframe.src = `/widget/overlay/${currentOverlay.uuid}?preview=${e.target.value}`;
            } else {
                iframe.src = 'about:blank';
            }

            buildFields(e.target.value);
        });
    }

    // 3. Construction des champs et écoute en direct
    function buildFields(templateId) {
        fieldsContainer.innerHTML = '';
        if (!templateId) return;

        const template = templates.find(t => t.id === templateId);
        if (!template || !template.fields) return;

        template.fields.forEach(field => {
            const wrapper = document.createElement('div');
            wrapper.className = 'form-group';
            wrapper.style.marginBottom = '20px';

            const val = liveSettings[field.key] !== undefined ? liveSettings[field.key] : (field.default !== undefined ? field.default : '');

            liveSettings[field.key] = val;

            // Si c'est une checkbox, on change un peu la disposition
            if (field.type === 'checkbox') {
                wrapper.innerHTML = `
                    <div style="display:flex; align-items:center; gap:10px;">
                        <input type="checkbox" id="field-${field.key}" ${val === true || val === 'true' ? 'checked' : ''} style="accent-color: var(--almeris-bright); width:18px; height:18px; cursor:pointer;">
                        <label for="field-${field.key}" style="color:var(--text-pure); font-size:0.85rem; cursor:pointer; margin:0;">${field.label}</label>
                    </div>`;
            } else {
                wrapper.innerHTML = `<label style="display:block; margin-bottom:6px; color:var(--text-pure); font-size:0.85rem;">${field.label}</label>`;
            }

            let inputElement;

            if (field.type === 'text' || field.type === 'number') {
                inputElement = document.createElement('input');
                inputElement.type = field.type;
                inputElement.className = 'login-input';
                if (field.type === 'number') {
                    inputElement.step = 'any';
                }
                inputElement.value = val;
                wrapper.appendChild(inputElement);
            } else if (field.type === 'color') {
                inputElement = document.createElement('input');
                inputElement.type = 'color';
                inputElement.value = val;
                inputElement.style.cssText = "width:100%; height:40px; cursor:pointer; background:transparent; border:none;";
                wrapper.appendChild(inputElement);
            } else if (field.type === 'playlist') {
                inputElement = document.createElement('select');
                inputElement.className = 'login-input';
                inputElement.innerHTML = `<option value="">-- Aucune --</option>`;
                playlists.forEach(pl => {
                    const opt = document.createElement('option');
                    opt.value = pl.uuid;
                    opt.textContent = pl.name;
                    if (val === pl.uuid) opt.selected = true;
                    inputElement.appendChild(opt);
                });
                wrapper.appendChild(inputElement);
            } else if (field.type === 'checkbox') {
                // L'input est déjà dans le innerHTML, on le récupère pour y attacher l'événement
                inputElement = wrapper.querySelector('input[type="checkbox"]');
            }

            // ⚡ CŒUR DU LIVE PREVIEW : Prise en charge des Checkbox
            if (inputElement) {
                inputElement.addEventListener('input', (e) => {
                    liveSettings[field.key] = field.type === 'checkbox' ? e.target.checked : e.target.value;
                    iframe.contentWindow.postMessage({ type: 'FOCAL_SETTINGS_UPDATE', settings: liveSettings }, window.location.origin);
                });
            }

            if (field.description) {
                wrapper.insertAdjacentHTML('beforeend', `<div style="font-size:0.75rem; color:rgba(255,255,255,0.4); margin-top:5px;">${field.description}</div>`);
            }

            fieldsContainer.appendChild(wrapper);
        });
    }

    // 4. Sauvegarde
    saveBtn.addEventListener('click', async () => {
        try {
            const res = await fetch(`/api/overlays/${overlayId}/config`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ template_name: templateSelect.value, pack_name: 'default', settings: liveSettings })
            });
            if (res.ok) appCore.showToast(appCore.i18n.t('global.toast_save_success'));
            else throw new Error("Erreur de sauvegarde.");
        } catch (e) { appCore.showToast(e.message, true); }
    });

    // 5. Copie du lien dans le presse-papier
    copyLinkBtn.addEventListener('click', () => {
        if (!currentOverlay || !currentOverlay.uuid) return;

        // Génération de l'URL absolue
        const widgetUrl = `${window.location.origin}/widget/overlay/${currentOverlay.uuid}?key=${widgetKey}`;

        // Copie via l'API native du navigateur
        navigator.clipboard.writeText(widgetUrl).then(() => {
            appCore.showToast("Lien du widget copié !");
        }).catch(() => {
            appCore.showToast("Erreur lors de la copie du lien.", true);
        });
    });

    init();
});
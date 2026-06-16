document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady;

    const overlayId = window.location.pathname.split('/').pop();
    const iframe = document.getElementById('preview-iframe');
    const container = document.getElementById('preview-container');
    const templateSelect = document.getElementById('template-select');
    const fieldsContainer = document.getElementById('dynamic-fields');
    const saveBtn = document.getElementById('save-btn');
    const copyLinkBtn = document.getElementById('copy-link-btn');

    let currentOverlay = null;
    let templates = [];
    let playlists = [];
    let liveSettings = {}; // L'état actuel des réglages

    // 1. Redimensionnement intelligent de l'iframe 1080p pour l'adapter à l'écran
    function resizeIframe() {
        const scale = Math.min(container.clientWidth / 1920, container.clientHeight / 1080) * 0.95;
        iframe.style.transform = `scale(${scale})`;
    }
    window.addEventListener('resize', resizeIframe);
    resizeIframe();

    // 2. Initialisation
    async function init() {
        try {
            const [overlayRes, tplRes, plRes] = await Promise.all([
                fetch(`/api/overlays/item/${overlayId}`),
                fetch('/api/overlays/templates'),
                fetch('/api/players')
            ]);

            currentOverlay = await overlayRes.json();
            templates = await tplRes.json();
            playlists = await plRes.json();

            document.getElementById('editor-title').textContent = `Studio d'Édition : ${currentOverlay.name}`;

            try { liveSettings = JSON.parse(currentOverlay.settings_json || '{}'); } catch (e) { }

            populateTemplateSelect();
            if (currentOverlay.template_name) {
                iframe.src = `/widget/overlay/${currentOverlay.uuid}`;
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
                templateSelect.innerHTML += `<option value="${tpl.id}" ${isSelected}>${tpl.name}</option>`;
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

            wrapper.innerHTML = `<label style="display:block; margin-bottom:6px; color:var(--text-pure); font-size:0.85rem;">${field.label}</label>`;
            const val = liveSettings[field.key] !== undefined ? liveSettings[field.key] : (field.default || '');

            let inputElement;

            if (field.type === 'text') {
                inputElement = document.createElement('input');
                inputElement.type = 'text';
                inputElement.className = 'login-input';
                inputElement.value = val;
            } else if (field.type === 'color') {
                inputElement = document.createElement('input');
                inputElement.type = 'color';
                inputElement.value = val;
                inputElement.style.cssText = "width:100%; height:40px; cursor:pointer; background:transparent; border:none;";
            } else if (field.type === 'playlist') {
                inputElement = document.createElement('select');
                inputElement.className = 'login-input';
                inputElement.innerHTML = `<option value="">-- Aucune --</option>`;
                playlists.forEach(pl => {
                    const sel = val === pl.uuid ? 'selected' : '';
                    inputElement.innerHTML += `<option value="${pl.uuid}" ${sel}>${pl.name}</option>`;
                });
            }

            // ⚡ CŒUR DU LIVE PREVIEW : Dès qu'une valeur change, on l'envoie à l'iframe
            inputElement.addEventListener('input', (e) => {
                liveSettings[field.key] = e.target.value;
                iframe.contentWindow.postMessage({ type: 'FOCAL_SETTINGS_UPDATE', settings: liveSettings }, '*');
            });

            wrapper.appendChild(inputElement);
            if (field.description) wrapper.innerHTML += `<div style="font-size:0.75rem; color:rgba(255,255,255,0.4); margin-top:5px;">${field.description}</div>`;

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

    if (copyLinkBtn) {
        copyLinkBtn.addEventListener('click', () => {
            const url = `${window.location.origin}/widget/overlay/${currentOverlay.uuid}`;
            navigator.clipboard.writeText(url).then(() => {
                appCore.showToast("Lien copié dans le presse-papiers ! ✅");
            }).catch(() => {
                appCore.showToast("Erreur de copie.", true);
            });
        });
    }

    // 5. Copie du lien dans le presse-papier
    copyLinkBtn.addEventListener('click', () => {
        if (!currentOverlay || !currentOverlay.uuid) return;

        // Génération de l'URL absolue
        const widgetUrl = `${window.location.origin}/widget/overlay/${currentOverlay.uuid}`;

        // Copie via l'API native du navigateur
        navigator.clipboard.writeText(widgetUrl).then(() => {
            appCore.showToast("Lien du widget copié !");
        }).catch(() => {
            appCore.showToast("Erreur lors de la copie du lien.", true);
        });
    });

    init();
});
document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady;

    const overlayId = window.location.pathname.split('/').filter(Boolean).pop();
    const iframe = document.getElementById('preview-iframe');
    const container = document.getElementById('preview-container');
    const templateSelect = document.getElementById('template-select');
    const resolutionSelect = document.getElementById('resolution-select');
    const dynamicForm = document.getElementById('dynamic-form');
    const fieldsContainer = document.getElementById('dynamic-fields');
    const saveBtn = document.getElementById('save-btn');
    const copyLinkBtn = document.getElementById('copy-link-btn');

    let currentOverlay = null;
    let savedTemplateName = null;
    let savedSettingsSnapshot = {};
    let templates = [];
    let playlists = [];
    let liveSettings = {};
    let widgetKey = '';
    let previewWidth = 1920;
    let previewHeight = 1080;

    // Empêche tout rechargement accidentel lorsque l'utilisateur appuie sur Entrée dans un champ texte
    if (dynamicForm) {
        dynamicForm.addEventListener('submit', (e) => e.preventDefault());
    }

    function resizeIframe() {
        iframe.style.width = previewWidth + 'px';
        iframe.style.height = previewHeight + 'px';

        const cW = container.clientWidth || previewWidth;
        const cH = container.clientHeight || previewHeight;
        const scale = Math.max(0.1, Math.min(cW / previewWidth, cH / previewHeight) * 0.95);
        iframe.style.transform = `scale(${scale})`;
    }
    window.addEventListener('resize', resizeIframe);

    if (resolutionSelect) {
        resolutionSelect.addEventListener('change', (e) => {
            const [w, h] = e.target.value.split('x');
            previewWidth = parseInt(w, 10) || 1920;
            previewHeight = parseInt(h, 10) || 1080;
            resizeIframe();
        });
    }

    function sendPreviewUpdate(isInitialSync = false) {
        if (!iframe || !iframe.contentWindow || !currentOverlay?.template_name) return;
        try {
            iframe.contentWindow.postMessage(
                { type: 'FOCAL_SETTINGS_UPDATE', settings: liveSettings, initialSync: isInitialSync },
                window.location.origin
            );
        } catch (_) {}
    }

    // Synchronise systématiquement les valeurs par défaut / modifiées dès que l'iframe d'aperçu est chargée
    iframe.addEventListener('load', () => {
        if (currentOverlay?.template_name) {
            sendPreviewUpdate(true);
        }
    });

    resizeIframe();

    async function init() {
        try {
            const [overlayRes, tplRes, plRes, keyRes] = await Promise.all([
                fetch(`/api/overlays/item/${encodeURIComponent(overlayId)}`),
                fetch('/api/overlays/templates'),
                fetch('/api/players'),
                fetch('/api/profile/widget-key')
            ]);

            if (overlayRes.redirected && overlayRes.url.includes('/login')) {
                window.location.href = `/login?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`;
                return;
            }
            if (!overlayRes.ok) {
                appCore.showToast(appCore.i18n.t('overlays.error_not_found'), true);
                setTimeout(() => { window.location.href = '/overlays-admin'; }, 1200);
                return;
            }

            currentOverlay = await overlayRes.json();
            templates = tplRes.ok ? await tplRes.json() : [];
            playlists = plRes.ok ? await plRes.json() : [];

            if (keyRes.ok) {
                const keyData = await keyRes.json();
                widgetKey = keyData.key || '';
            }

            document.getElementById('editor-title').textContent =
                `${appCore.i18n.t('overlays.editor_title_prefix')} ${currentOverlay.name}`;

            savedTemplateName = currentOverlay.template_name || null;
            try {
                savedSettingsSnapshot = JSON.parse(currentOverlay.settings_json || '{}') || {};
            } catch (_) {
                savedSettingsSnapshot = {};
            }

            // Adapte automatiquement le format du canevas par défaut pour le type Chatting
            if (currentOverlay.type === 'chatting' && resolutionSelect && currentOverlay.template_name === 'widget-chat') {
                resolutionSelect.value = '400x800';
                previewWidth = 400;
                previewHeight = 800;
                resizeIframe();
            }

            populateTemplateSelect();
            if (currentOverlay.template_name) {
                buildFields(currentOverlay.template_name, savedSettingsSnapshot);
                iframe.src = `/widget/overlay/${encodeURIComponent(currentOverlay.uuid)}?preview=${encodeURIComponent(currentOverlay.template_name)}`;
            }
        } catch (e) {
            appCore.showToast(e.message, true);
        }
    }

    function populateTemplateSelect() {
        templateSelect.innerHTML = '';
        const placeholderOpt = document.createElement('option');
        placeholderOpt.value = '';
        placeholderOpt.textContent = appCore.i18n.t('overlays.editor_choose_template');
        templateSelect.appendChild(placeholderOpt);

        templates.forEach(tpl => {
            const tplKey = tpl.folder || tpl.id;
            const isSelected = currentOverlay.template_name === tpl.id || currentOverlay.template_name === tpl.folder;
            const isCompatible = !tpl.compatible_types || tpl.compatible_types.includes(currentOverlay.type);

            if (isCompatible || isSelected) {
                const opt = document.createElement('option');
                opt.value = tplKey;
                opt.textContent = tpl.name;
                if (isSelected) opt.selected = true;
                templateSelect.appendChild(opt);
            }
        });

        templateSelect.addEventListener('change', (e) => {
            const selectedKey = e.target.value;
            currentOverlay.template_name = selectedKey || null;

            const baseValues = (selectedKey && selectedKey === savedTemplateName)
                ? savedSettingsSnapshot
                : {};
            buildFields(selectedKey, baseValues);

            if (selectedKey) {
                iframe.src = `/widget/overlay/${encodeURIComponent(currentOverlay.uuid)}?preview=${encodeURIComponent(selectedKey)}`;
            } else {
                iframe.src = 'about:blank';
            }
        });
    }

    function buildFields(templateKey, initialValues = {}) {
        fieldsContainer.innerHTML = '';
        liveSettings = {};
        if (!templateKey) return;

        const template = templates.find(t => t.id === templateKey || t.folder === templateKey);
        if (!template || !Array.isArray(template.fields)) return;

        template.fields.forEach(field => {
            const wrapper = document.createElement('div');
            wrapper.className = 'form-group';
            wrapper.style.marginBottom = '20px';

            const hasInitial = Object.prototype.hasOwnProperty.call(initialValues, field.key) && initialValues[field.key] !== undefined;
            const val = hasInitial ? initialValues[field.key] : (field.default !== undefined ? field.default : '');
            liveSettings[field.key] = val;

            let inputElement = null;

            if (field.type === 'checkbox') {
                const row = document.createElement('div');
                row.style.cssText = 'display:flex; align-items:center; gap:10px;';

                inputElement = document.createElement('input');
                inputElement.type = 'checkbox';
                inputElement.id = `field-${field.key}`;
                inputElement.checked = val === true || val === 'true';
                inputElement.style.cssText = 'accent-color: var(--almeris-bright); width:18px; height:18px; cursor:pointer;';
                liveSettings[field.key] = inputElement.checked;

                const labelEl = document.createElement('label');
                labelEl.htmlFor = inputElement.id;
                labelEl.style.cssText = 'color:var(--text-pure); font-size:0.85rem; cursor:pointer; margin:0;';
                labelEl.textContent = field.label;

                row.appendChild(inputElement);
                row.appendChild(labelEl);
                wrapper.appendChild(row);
            } else {
                const labelEl = document.createElement('label');
                labelEl.htmlFor = `field-${field.key}`;
                labelEl.style.cssText = 'display:block; margin-bottom:6px; color:var(--text-pure); font-size:0.85rem;';
                labelEl.textContent = field.label;
                wrapper.appendChild(labelEl);

                if (field.type === 'text' || field.type === 'number') {
                    inputElement = document.createElement('input');
                    inputElement.id = `field-${field.key}`;
                    inputElement.type = field.type;
                    inputElement.className = 'login-input';
                    if (field.type === 'number') {
                        inputElement.step = 'any';
                    }
                    inputElement.value = val;
                    wrapper.appendChild(inputElement);
                } else if (field.type === 'color') {
                    inputElement = document.createElement('input');
                    inputElement.id = `field-${field.key}`;
                    inputElement.type = 'color';
                    inputElement.value = val || '#00ffcc';
                    inputElement.style.cssText = 'width:100%; height:40px; cursor:pointer; background:transparent; border:none;';
                    wrapper.appendChild(inputElement);
                } else if (field.type === 'playlist') {
                    inputElement = document.createElement('select');
                    inputElement.id = `field-${field.key}`;
                    inputElement.className = 'login-input';

                    const noneOpt = document.createElement('option');
                    noneOpt.value = '';
                    noneOpt.textContent = appCore.i18n.t('overlays.editor_none_option');
                    inputElement.appendChild(noneOpt);

                    playlists.forEach(pl => {
                        const opt = document.createElement('option');
                        opt.value = pl.uuid;
                        opt.textContent = pl.name;
                        if (val === pl.uuid) opt.selected = true;
                        inputElement.appendChild(opt);
                    });
                    wrapper.appendChild(inputElement);
                }
            }

            if (inputElement) {
                const syncFieldValue = (e) => {
                    liveSettings[field.key] = field.type === 'checkbox' ? e.target.checked : e.target.value;
                    sendPreviewUpdate(false);
                };
                inputElement.addEventListener('input', syncFieldValue);
                if (field.type === 'checkbox' || field.type === 'playlist') {
                    inputElement.addEventListener('change', syncFieldValue);
                }
            }

            if (field.description) {
                const descEl = document.createElement('div');
                descEl.style.cssText = 'font-size:0.75rem; color:rgba(255,255,255,0.4); margin-top:5px;';
                descEl.textContent = field.description;
                wrapper.appendChild(descEl);
            }

            fieldsContainer.appendChild(wrapper);
        });
    }

    saveBtn.addEventListener('click', async () => {
        if (!templateSelect.value) {
            appCore.showToast(appCore.i18n.t('overlays.error_select_template'), true);
            return;
        }
        try {
            const res = await fetch(`/api/overlays/${encodeURIComponent(overlayId)}/config`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    template_name: templateSelect.value,
                    pack_name: 'default',
                    settings: liveSettings
                })
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok) {
                savedTemplateName = templateSelect.value;
                savedSettingsSnapshot = { ...liveSettings };
                appCore.showToast(appCore.i18n.t('global.toast_save_success'));
            } else {
                throw new Error(data.error || appCore.i18n.t('overlays.error_save'));
            }
        } catch (e) {
            appCore.showToast(e.message, true);
        }
    });

    copyLinkBtn.addEventListener('click', () => {
        if (!currentOverlay || !currentOverlay.uuid) return;
        const widgetUrl = `${window.location.origin}/widget/overlay/${currentOverlay.uuid}?key=${encodeURIComponent(widgetKey)}`;

        navigator.clipboard.writeText(widgetUrl).then(() => {
            appCore.showToast(appCore.i18n.t('overlays.toast_link_copied'));
        }).catch(() => {
            appCore.showToast(appCore.i18n.t('overlays.error_copy_link'), true);
        });
    });

    await init();
});
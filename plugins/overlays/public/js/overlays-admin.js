document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady;

    const form = document.getElementById('create-overlay-form');
    const formError = document.getElementById('form-error');
    const listContainer = document.getElementById('overlay-list');
    const cardTemplate = document.getElementById('overlay-card-template');

    let availableTemplates = [];
    let widgetKey = '';

    // 1. Chargement initial des ressources
    async function init() {
        try {
            const [overlaysRes, tplRes, keyRes] = await Promise.all([
                fetch('/api/overlays'),
                fetch('/api/overlays/templates'),
                fetch('/api/profile/widget-key')
            ]);

            if (overlaysRes.redirected && overlaysRes.url.includes('/login')) {
                window.location.href = `/login?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`;
                return;
            }

            const overlays = await overlaysRes.json();
            availableTemplates = tplRes.ok ? await tplRes.json() : [];

            if (keyRes.ok) {
                const keyData = await keyRes.json();
                widgetKey = keyData.key || '';
            }

            renderOverlays(Array.isArray(overlays) ? overlays : []);
        } catch (err) {
            console.error("Erreur d'initialisation :", err);
        }
    }

    // 2. Création d'un nouvel écran (pré-configuré automatiquement avec le modèle par défaut)
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (formError) formError.style.display = 'none';

        const name = document.getElementById('overlay-name').value.trim();
        const type = document.getElementById('overlay-type').value;

        try {
            const res = await fetch('/api/overlays', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name, type })
            });

            if (res.redirected && res.url.includes('/login')) {
                window.location.href = `/login?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`;
                return;
            }

            const data = await res.json();
            if (!res.ok) throw new Error(data.error || appCore.i18n.t('global.error'));

            form.reset();
            appCore.showToast(appCore.i18n.t('global.toast_save_success'));
            await init();
        } catch (err) {
            if (formError) {
                formError.textContent = err.message;
                formError.style.display = 'block';
            }
            appCore.showToast(err.message, true);
        }
    });

    // 3. Rendu de la liste
    function renderOverlays(overlays) {
        listContainer.innerHTML = '';
        if (overlays.length === 0) {
            const emptyP = document.createElement('p');
            emptyP.style.cssText = 'text-align: center; color: rgba(255,255,255,0.3);';
            emptyP.textContent = appCore.i18n.t('overlays.empty_list');
            listContainer.appendChild(emptyP);
            return;
        }

        overlays.forEach(overlay => {
            const clone = document.importNode(cardTemplate.content, true);
            clone.querySelector('.card-name').textContent = overlay.name;

            const typeLabel = appCore.i18n.t(`overlays.type_${overlay.type}`);
            const matchedTpl = availableTemplates.find((t) => t.id === overlay.template_name || t.folder === overlay.template_name);
            const tplLabel = matchedTpl
                ? `${appCore.i18n.t('overlays.model_label')} ${matchedTpl.name}`
                : (overlay.template_name || appCore.i18n.t('overlays.model_unconfigured'));

            const cardTypeEl = clone.querySelector('.card-type');
            cardTypeEl.textContent = `${typeLabel} — ${tplLabel}`;
            if (!overlay.template_name) {
                cardTypeEl.style.color = '#ffcc00';
            }

            const widgetUrl = `${window.location.origin}/widget/overlay/${overlay.uuid}?key=${encodeURIComponent(widgetKey)}`;
            const urlInput = clone.querySelector('.url-input');
            urlInput.value = widgetUrl;

            const copyBtn = clone.querySelector('.btn-copy');
            copyBtn.textContent = appCore.i18n.t('overlays.btn_copy');
            copyBtn.addEventListener('click', () => {
                const onCopied = () => {
                    copyBtn.textContent = appCore.i18n.t('overlays.btn_copied');
                    copyBtn.style.background = '#00ffcc';
                    copyBtn.style.color = '#000';
                    setTimeout(() => {
                        copyBtn.textContent = appCore.i18n.t('overlays.btn_copy');
                        copyBtn.removeAttribute('style');
                    }, 2000);
                };

                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(widgetUrl).then(onCopied).catch(() => {
                        appCore.showToast(appCore.i18n.t('global.error'), true);
                    });
                } else {
                    urlInput.select();
                    document.execCommand('copy');
                    onCopied();
                }
            });

            // Lien direct vers le Studio d'Édition (compatible docks OBS et clic molette)
            const configLink = clone.querySelector('.btn-config');
            configLink.href = `/overlay-editor/${overlay.id}`;
            configLink.textContent = appCore.i18n.t('overlays.btn_configure');

            const deleteBtn = clone.querySelector('.btn-delete-config');
            deleteBtn.textContent = appCore.i18n.t('overlays.btn_delete');
            deleteBtn.addEventListener('click', async () => {
                if (confirm(appCore.i18n.t('overlays.confirm_delete').replace('{name}', overlay.name))) {
                    await fetch(`/api/overlays/${overlay.id}`, { method: 'DELETE' });
                    await init();
                }
            });

            listContainer.appendChild(clone);
        });
    }

    await init();
});
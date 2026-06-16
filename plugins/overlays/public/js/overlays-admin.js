document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady;

    const form = document.getElementById('create-overlay-form');
    const formError = document.getElementById('form-error');
    const listContainer = document.getElementById('overlay-list');
    const cardTemplate = document.getElementById('overlay-card-template');

    loadOverlays();

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        formError.style.display = 'none';

        const name = document.getElementById('overlay-name').value;
        const type = document.getElementById('overlay-type').value;

        try {
            const res = await fetch('/api/overlays', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name, type })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "Erreur de création.");

            form.reset();
            appCore.showToast(appCore.i18n.t('global.toast_save_success'));
            loadOverlays();
        } catch (err) {
            formError.textContent = err.message;
            formError.style.display = 'block';
        }
    });

    async function loadOverlays() {
        try {
            const res = await fetch('/api/overlays');
            const overlays = await res.json();
            listContainer.innerHTML = '';

            if (overlays.length === 0) {
                listContainer.innerHTML = `<p style="text-align: center; font-style: italic; color: rgba(255,255,255,0.3);">${appCore.i18n.t('overlays.empty_list')}</p>`;
                return;
            }

            overlays.forEach(overlay => {
                const clone = document.importNode(cardTemplate.content, true);

                clone.querySelector('.card-name').textContent = overlay.name;
                clone.querySelector('.card-type').textContent = appCore.i18n.t(`overlays.type_${overlay.type}`);

                // Dans le futur, l'URL pointera vers le widget final de l'écran
                const widgetUrl = `${window.location.origin}/widget/overlay/${overlay.uuid}`;
                const urlInput = clone.querySelector('.url-input');
                urlInput.value = widgetUrl;

                const copyBtn = clone.querySelector('.btn-copy');
                copyBtn.textContent = appCore.i18n.t('player.btn_copy');
                copyBtn.addEventListener('click', () => {
                    navigator.clipboard.writeText(widgetUrl);
                    copyBtn.textContent = appCore.i18n.t('player.btn_copied');
                    copyBtn.style.background = '#00ffcc';
                    copyBtn.style.color = '#000';
                    setTimeout(() => {
                        copyBtn.textContent = appCore.i18n.t('player.btn_copy');
                        copyBtn.removeAttribute('style');
                    }, 2000);
                });

                const deleteBtn = clone.querySelector('.btn-delete-config');
                deleteBtn.addEventListener('click', async () => {
                    const confirmMsg = appCore.i18n.t('overlays.confirm_delete').replace('{name}', overlay.name);
                    if (confirm(confirmMsg)) {
                        await fetch(`/api/overlays/${overlay.id}`, { method: 'DELETE' });
                        loadOverlays();
                    }
                });

                listContainer.appendChild(clone);
            });
        } catch (err) { console.error(err); }
    }
});
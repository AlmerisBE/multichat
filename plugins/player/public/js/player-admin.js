document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady;

    const form = document.getElementById('create-player-form');
    const formError = document.getElementById('form-error');
    const configListContainer = document.getElementById('config-list');
    const cardTemplate = document.getElementById('config-card-template');
    let widgetKey = '';

    async function fetchWidgetKey() {
        try {
            const res = await fetch('/api/profile/widget-key');
            if (res.ok && !res.redirected) {
                const data = await res.json();
                widgetKey = data.key || '';
            }
        } catch (_) {}
    }

    await fetchWidgetKey();
    await loadConfigs();

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        formError.style.display = 'none';

        const name = document.getElementById('config-name').value.trim();
        const twitchChannel = document.getElementById('twitch-channel').value.trim();
        const youtubePlaylistId = document.getElementById('yt-playlist').value.trim();

        if (!twitchChannel && !youtubePlaylistId) {
            formError.textContent = appCore.i18n.t('player.error_min_source');
            formError.style.display = 'block';
            return;
        }

        try {
            const response = await fetch('/api/players', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name, twitchChannel, youtubePlaylistId })
            });

            if (response.redirected && response.url.includes('/login')) {
                window.location.href = `/login?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`;
                return;
            }

            const data = await response.json();

            if (!response.ok) throw new Error(data.error || appCore.i18n.t('global.error'));

            form.reset();
            await loadConfigs();
        } catch (err) {
            formError.textContent = err.message;
            formError.style.display = 'block';
        }
    });

    async function loadConfigs() {
        try {
            const response = await fetch('/api/players');
            if (response.redirected && response.url.includes('/login')) {
                window.location.href = `/login?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`;
                return;
            }
            const configs = await response.json();

            configListContainer.innerHTML = '';

            if (!Array.isArray(configs) || configs.length === 0) {
                const emptyP = document.createElement('p');
                emptyP.style.cssText = 'text-align: center; font-style: italic; color: rgba(255,255,255,0.3);';
                emptyP.textContent = appCore.i18n.t('player.empty_list');
                configListContainer.appendChild(emptyP);
                return;
            }

            configs.forEach(config => {
                const clone = document.importNode(cardTemplate.content, true);

                clone.querySelector('.card-name').textContent = config.name;

                const sources = [];
                if (config.twitch_channel) sources.push(`Twitch (${config.twitch_channel})`);
                if (config.youtube_playlist_id) sources.push(`YouTube (${config.youtube_playlist_id})`);
                const sourcesText = sources.length > 0 ? sources.join(' & ') : appCore.i18n.t('player.source_none');
                clone.querySelector('.card-sources').textContent = `${appCore.i18n.t('player.sources_label')} ${sourcesText}`;

                // Génération de l'URL sécurisée du widget pour OBS (révocable via widget_key)
                const keySuffix = widgetKey ? `?key=${encodeURIComponent(widgetKey)}` : '';
                const widgetUrl = `${window.location.origin}/widget/player/${config.uuid}${keySuffix}`;
                const urlInput = clone.querySelector('.url-input');
                urlInput.value = widgetUrl;

                const copyBtn = clone.querySelector('.btn-copy');
                copyBtn.textContent = appCore.i18n.t('player.btn_copy');
                copyBtn.addEventListener('click', () => {
                    navigator.clipboard.writeText(widgetUrl).then(() => {
                        copyBtn.textContent = appCore.i18n.t('player.btn_copied');
                        copyBtn.style.background = '#00ffcc';
                        copyBtn.style.color = '#000';
                        setTimeout(() => {
                            copyBtn.textContent = appCore.i18n.t('player.btn_copy');
                            copyBtn.removeAttribute('style');
                        }, 2000);
                    }).catch(() => {
                        appCore.showToast(appCore.i18n.t('global.error'), true);
                    });
                });

                const deleteBtn = clone.querySelector('.btn-delete-config');
                deleteBtn.textContent = appCore.i18n.t('player.btn_delete');
                deleteBtn.addEventListener('click', async () => {
                    const confirmMsg = appCore.i18n.t('player.confirm_delete').replace('{name}', config.name);
                    if (confirm(confirmMsg)) {
                        await fetch(`/api/players/${config.id}`, { method: 'DELETE' });
                        await loadConfigs();
                    }
                });

                configListContainer.appendChild(clone);
            });
        } catch (err) {
            console.error("Impossible de charger les régies :", err.message);
        }
    }
});
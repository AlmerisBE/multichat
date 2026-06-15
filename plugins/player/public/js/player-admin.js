document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('create-player-form');
    const formError = document.getElementById('form-error');
    const configListContainer = document.getElementById('config-list');
    const cardTemplate = document.getElementById('config-card-template');

    // Chargement initial des données
    loadConfigs();

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        formError.style.display = 'none';

        const name = document.getElementById('config-name').value;
        const twitchChannel = document.getElementById('twitch-channel').value;
        const youtubePlaylistId = document.getElementById('yt-playlist').value;

        try {
            const response = await fetch('/api/players', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name, twitchChannel, youtubePlaylistId })
            });

            const data = await response.json();

            if (!response.ok) throw new Error(data.error || "Erreur lors de la création.");

            form.reset();
            loadConfigs(); // Rechargement de la liste
        } catch (err) {
            formError.textContent = err.message;
            formError.style.display = 'block';
        }
    });

    async function loadConfigs() {
        try {
            const response = await fetch('/api/players');
            const configs = await response.json();

            configListContainer.innerHTML = '';

            if (configs.length === 0) {
                configListContainer.innerHTML = `<p style="text-align: center; font-style: italic; color: rgba(255,255,255,0.3);">${appCore.i18n.t('player.empty_list')}</p>`;
                return;
            }

            configs.forEach(config => {
                const clone = document.importNode(cardTemplate.content, true);
                
                clone.querySelector('.card-name').textContent = config.name;
                
                // Formater l'affichage des sources actives
                const sources = [];
                if (config.twitch_channel) sources.push(`Twitch (${config.twitch_channel})`);
                if (config.youtube_playlist_id) sources.push(`YouTube (Playlist)`);
                clone.querySelector('.card-sources').textContent = `${appCore.i18n.t('player.sources_label')} ${sources.join(' & ') || 'Aucune'}`;

                // Génération de l'URL absolue du widget public pour OBS
                const widgetUrl = `${window.location.origin}/widget/player/${config.uuid}`;
                const urlInput = clone.querySelector('.url-input');
                urlInput.value = widgetUrl;

                // Bouton Copier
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

                // Bouton Supprimer
                const deleteBtn = clone.querySelector('.btn-delete-config');
                deleteBtn.textContent = appCore.i18n.t('player.btn_delete');
                deleteBtn.addEventListener('click', async () => {
                    const confirmMsg = appCore.i18n.t('player.confirm_delete').replace('{name}', config.name);
                   if (confirm(confirmMsg)) {
                        await fetch(`/api/players/${config.id}`, { method: 'DELETE' });
                        loadConfigs();
                    }
                });

                configListContainer.appendChild(clone);
            });
        } catch (err) {
            console.error("Impossible de charger les régies :", err.message);
        }
    }
});
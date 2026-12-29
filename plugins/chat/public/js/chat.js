// --- LOGIQUE CLIENT - CHAT COMBINÉ ---

const messagesUl = document.getElementById('messages');
const messageTemplate = document.getElementById('message-item-template');
const SCROLL_THRESHOLD = 50;

// ==========================================================================
// ⚙️ GESTION DES PARAMÈTRES D'AFFICHAGE (Sauvegardés en LocalStorage)
// ==========================================================================
const settingsBtn = document.getElementById('chat-settings-btn');
const settingsPanel = document.getElementById('chat-settings-panel');
const closeSettingsBtn = document.getElementById('close-settings-btn');
const fontSizeSlider = document.getElementById('font-size-slider');
const fontSizeDisplay = document.getElementById('font-size-display');
const toggleTimestamps = document.getElementById('toggle-timestamps');
const dynamicTogglesContainer = document.getElementById('dynamic-platform-toggles');

// Chargement des paramètres sauvegardés (ou valeurs par défaut)
let chatSettings = JSON.parse(localStorage.getItem('focal_chat_settings')) || {
    fontSize: 16,
    showTimestamps: false,
    platforms: {} // ⚡ Stockage dynamique (ex: { twitch: true, youtube: true })
};

// 🔄 Rétrocompatibilité : Migration silencieuse de l'ancienne sauvegarde vers le nouveau format
if (chatSettings.showTwitch !== undefined) {
    chatSettings.platforms = { twitch: chatSettings.showTwitch, youtube: chatSettings.showYoutube };
    delete chatSettings.showTwitch;
    delete chatSettings.showYoutube;
}

/**
 * Applique visuellement les paramètres sur le DOM (CSS)
 */
function applySettings() {
    // Application de la taille de police
    messagesUl.style.setProperty('--chat-font-size', `${chatSettings.fontSize}px`);
    fontSizeDisplay.textContent = `${chatSettings.fontSize}px`;
    fontSizeSlider.value = chatSettings.fontSize;

    // Horodatage
    toggleTimestamps.checked = chatSettings.showTimestamps;
    if (chatSettings.showTimestamps) messagesUl.classList.add('show-timestamps');
    else messagesUl.classList.remove('show-timestamps');

    // ⚡ Filtrage dynamique des plateformes
    for (const platformId in chatSettings.platforms) {
        if (chatSettings.platforms[platformId]) {
            messagesUl.classList.remove(`hide-${platformId}`);
        } else {
            messagesUl.classList.add(`hide-${platformId}`);
        }
    }

    // Sauvegarde en base locale
    localStorage.setItem('focal_chat_settings', JSON.stringify(chatSettings));
    messagesUl.scrollTop = messagesUl.scrollHeight;
}

/**
 * Initialisation Asynchrone (Génération du menu)
 */
async function initSettingsPanel() {
    await appCore.isReady; // On attend le Manifeste du serveur

    // Création des cases à cocher
    for (const [platformId, config] of Object.entries(appCore.platforms)) {
        // Par défaut, toute nouvelle plateforme est affichée
        if (chatSettings.platforms[platformId] === undefined) {
            chatSettings.platforms[platformId] = true;
        }

        const row = document.createElement('div');
        row.className = 'setting-checkbox-row';
        row.innerHTML = `
            <input type="checkbox" id="toggle-${platformId}" ${chatSettings.platforms[platformId] ? 'checked' : ''}>
            <label for="toggle-${platformId}">
                <i class="bi ${config.icon}" style="color: ${config.color}; margin-right: 5px;"></i> ${appCore.i18n.t('chat.filter_platform').replace('{platform}', config.displayName)}
            </label>
        `;
        dynamicTogglesContainer.appendChild(row);

        // Écouteur d'événement sur cette nouvelle case
        document.getElementById(`toggle-${platformId}`).addEventListener('change', (e) => {
            chatSettings.platforms[platformId] = e.target.checked;
            applySettings();
        });

        const styleId = `style-hide-${platformId}`;
        if (!document.getElementById(styleId)) {
            const styleDef = document.createElement('style');
            styleDef.id = styleId;
            styleDef.textContent = `.chat-messages.hide-${platformId} .message-item.${platformId} { display: none !important; }`;
            document.head.appendChild(styleDef);
        }
    }

    applySettings();
}

// Initialisation au démarrage
initSettingsPanel();

// Écouteurs de base du panneau
settingsBtn.addEventListener('click', () => settingsPanel.classList.toggle('hidden'));
closeSettingsBtn.addEventListener('click', () => settingsPanel.classList.add('hidden'));

fontSizeSlider.addEventListener('input', (e) => {
    chatSettings.fontSize = e.target.value;
    applySettings();
});
toggleTimestamps.addEventListener('change', (e) => {
    chatSettings.showTimestamps = e.target.checked;
    applySettings();
});

// ==========================================================================
// 💬 GESTION DES MESSAGES ET ENVOI
// ==========================================================================

// 1. Refactorisation : Fonction isolée pour afficher un message
function renderMessage(msg) {
    if (!messageTemplate || !messagesUl) return;

    const clone = document.importNode(messageTemplate.content, true);
    const li = clone.querySelector('.message-item');

    li.classList.add(msg.platform);
    appCore.applyPlatformStyle(li, msg.platform);

    const timeSpan = li.querySelector('.msg-time');
    if (msg.timestamp) timeSpan.textContent = appCore.time.formatTimeWithSeconds(msg.timestamp);

    const authorSpan = li.querySelector('.msg-author');
    authorSpan.textContent = msg.author;
    if (msg.color) authorSpan.style.color = msg.color;

    if (msg.isHighlight && msg.meta) {
        li.classList.add('highlight-card-item', `highlight-${msg.meta.type}`);
        const badgeText = msg.meta.amount || msg.meta.detail || 'Interaction';
        if (badgeText) {
            const badge = document.createElement('span');
            badge.className = 'highlight-status-badge';
            badge.textContent = badgeText;
            li.querySelector('.msg-header').appendChild(badge);
        }

        const textContainer = li.querySelector('.msg-text');
        if (msg.text) {
            textContainer.textContent = msg.text;
            textContainer.className = 'msg-text highlight-text-box';
        } else {
            textContainer.textContent = appCore.i18n.t('chat.supported_stream');
            textContainer.className = 'msg-text highlight-text-empty';
        }
    } else {
        li.querySelector('.msg-text').textContent = msg.text;
    }

    const isUserAtBottom = (messagesUl.scrollHeight - messagesUl.scrollTop - messagesUl.clientHeight) <= SCROLL_THRESHOLD;
    messagesUl.appendChild(li);

    if (isUserAtBottom) messagesUl.scrollTop = messagesUl.scrollHeight;
}

// 2. Écoute des messages venant du serveur
appCore.socket.on('chat-message', renderMessage);

// ⚡ RESTAURATION : Historique Chat depuis SQLite
appCore.socket.on('chat-history', (messages) => {
    messagesUl.innerHTML = '';
    messages.forEach(msg => renderMessage(msg));
});

// 3. Logique des boutons de sélection de plateforme
document.querySelectorAll('.target-btn').forEach(btn => {
    btn.addEventListener('click', () => btn.classList.toggle('active'));
});

// 4. Soumission du formulaire d'envoi
document.getElementById('chat-send-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('chat-message-input');
    const text = input.value.trim();
    if (!text) return;

    // Récupère les plateformes actives
    const platforms = Array.from(document.querySelectorAll('.target-btn.active')).map(b => b.dataset.platform);

    if (platforms.length === 0) {
        return appCore.showToast(appCore.i18n.t('chat.no_platform_selected'), true);
    }

    // Affichage immédiat pour fluidité visuelle (Optimistic UI)
    input.value = '';
    platforms.forEach(plat => {
        renderMessage({
            platform: plat,
            author: appCore.i18n.t('chat.you_label'),
            text: text,
            color: '#00ffcc',
            timestamp: Date.now()
        });
    });

    // Envoi silencieux au serveur
    try {
        const res = await fetch('/api/chat/send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text, platforms })
        });
        if (!res.ok) throw new Error("Erreur");
    } catch (err) {
        appCore.showToast(appCore.i18n.t('chat.send_error'), true);
    }
});
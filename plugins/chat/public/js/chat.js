// --- LOGIQUE CLIENT - CHAT COMBINÉ ---

const messagesUl = document.getElementById('messages');
const messageTemplate = document.getElementById('message-item-template');
const SCROLL_THRESHOLD = 50;
const MAX_DOM_MESSAGES = 250;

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
let chatSettings = {};
try {
    chatSettings = JSON.parse(localStorage.getItem('focal_chat_settings')) || {};
} catch (_) {
    chatSettings = {};
}
chatSettings = {
    fontSize: Number(chatSettings.fontSize) || 16,
    showTimestamps: Boolean(chatSettings.showTimestamps),
    platforms: chatSettings.platforms && typeof chatSettings.platforms === 'object' ? chatSettings.platforms : {},
    targets: chatSettings.targets && typeof chatSettings.targets === 'object' ? chatSettings.targets : {}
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

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.id = `toggle-${platformId}`;
        checkbox.checked = Boolean(chatSettings.platforms[platformId]);

        const label = document.createElement('label');
        label.htmlFor = checkbox.id;

        const iconEl = document.createElement('i');
        iconEl.className = `bi ${config.icon}`;
        iconEl.style.color = config.color;
        iconEl.style.marginRight = '5px';

        label.appendChild(iconEl);
        label.appendChild(document.createTextNode(' ' + appCore.i18n.t('chat.filter_platform').replace('{platform}', config.displayName)));

        row.appendChild(checkbox);
        row.appendChild(label);
        dynamicTogglesContainer.appendChild(row);

        // Écouteur d'événement sur cette nouvelle case
        checkbox.addEventListener('change', (e) => {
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

    // Synchronisation intelligente des boutons cibles d'envoi avec l'état réel des comptes liés
    await Promise.all(
        Array.from(document.querySelectorAll('.target-btn')).map(async (btn) => {
            const plat = btn.dataset.platform;
            if (!plat) return;
            try {
                const statusRes = await fetch(`/api/platforms/status/${encodeURIComponent(plat)}`);
                if (statusRes.ok && !statusRes.redirected) {
                    const status = await statusRes.json();
                    const isAvailable = Boolean(status.hasTokens && status.isEnabled);
                    if (!isAvailable) {
                        btn.classList.remove('active');
                    } else if (chatSettings.targets[plat] !== undefined) {
                        btn.classList.toggle('active', Boolean(chatSettings.targets[plat]));
                    } else {
                        btn.classList.add('active');
                    }
                }
            } catch (_) {}
        })
    );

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

// File d'attente jusqu'au chargement complet d'AppCore (icônes plateformes + traductions i18n)
let isCoreReady = false;
let pendingHistory = null;
const pendingMessages = [];

appCore.isReady.then(() => {
    isCoreReady = true;
    if (pendingHistory !== null) {
        messagesUl.innerHTML = '';
        pendingHistory.forEach((m) => renderMessage(m));
        pendingHistory = null;
    }
    while (pendingMessages.length > 0) {
        renderMessage(pendingMessages.shift());
    }
});

// 1. Refactorisation : Fonction isolée pour afficher un message
function renderMessage(msg) {
    if (!messageTemplate || !messagesUl || !msg) return;

    const clone = document.importNode(messageTemplate.content, true);
    const li = clone.querySelector('.message-item');

    if (msg.platform) {
        li.classList.add(String(msg.platform).toLowerCase());
        appCore.applyPlatformStyle(li, msg.platform);
    }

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

    // Plafond mémoire DOM pour garder OBS Studio fluide sur les streams longs (8h+)
    while (messagesUl.children.length > MAX_DOM_MESSAGES) {
        messagesUl.removeChild(messagesUl.firstElementChild);
    }

    if (isUserAtBottom) messagesUl.scrollTop = messagesUl.scrollHeight;
}

// 2. Écoute immédiate des messages venant du serveur (sans course critique avec AppCore)
appCore.socket.on('chat-message', (msg) => {
    if (!isCoreReady) {
        pendingMessages.push(msg);
        return;
    }
    renderMessage(msg);
});

// ⚡ RESTAURATION : Historique Chat depuis SQLite
appCore.socket.on('chat-history', (messages) => {
    const safeList = Array.isArray(messages) ? messages : [];
    if (!isCoreReady) {
        pendingHistory = safeList;
        pendingMessages.length = 0;
        return;
    }
    messagesUl.innerHTML = '';
    safeList.forEach(msg => renderMessage(msg));
});

// 3. Logique des boutons de sélection de plateforme (avec persistance locale)
document.querySelectorAll('.target-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        btn.classList.toggle('active');
        if (btn.dataset.platform) {
            chatSettings.targets[btn.dataset.platform] = btn.classList.contains('active');
            localStorage.setItem('focal_chat_settings', JSON.stringify(chatSettings));
        }
    });
});

// 4. Soumission du formulaire d'envoi (avec vérification réelle du statut de livraison par plateforme)
document.getElementById('chat-send-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('chat-message-input');
    const submitBtn = e.currentTarget.querySelector('.btn-send-chat');
    const text = input.value.trim();
    if (!text) return;

    const platforms = Array.from(document.querySelectorAll('.target-btn.active')).map(b => b.dataset.platform);
    if (platforms.length === 0) {
        return appCore.showToast(appCore.i18n.t('chat.no_platform_selected'), true);
    }

    const authorLabel = appCore.i18n.t('chat.you_label') !== '[chat.you_label]'
        ? appCore.i18n.t('chat.you_label')
        : 'Focal (Vous)';

    if (submitBtn) submitBtn.disabled = true;

    try {
        const res = await fetch('/api/chat/send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text, platforms, authorLabel })
        });

        if (res.redirected && res.url.includes('/login')) {
            window.location.href = `/login?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`;
            return;
        }

        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success || !data.sentCount) {
            throw new Error(data.error || 'send_failed');
        }

        // Message livré (et diffusé en temps réel via EventBus -> chat-message sur tous les écrans)
        input.value = '';

        if (Array.isArray(data.failedPlatforms) && data.failedPlatforms.length > 0) {
            const partialTpl = appCore.i18n.t('chat.send_partial_error');
            const msg = partialTpl !== '[chat.send_partial_error]'
                ? partialTpl.replace('{platforms}', data.failedPlatforms.join(', '))
                : `Envoi partiel — échec sur : ${data.failedPlatforms.join(', ')}`;
            appCore.showToast(msg, true);
        }
    } catch (_) {
        appCore.showToast(appCore.i18n.t('chat.send_error'), true);
    } finally {
        if (submitBtn) submitBtn.disabled = false;
        input.focus();
    }
});
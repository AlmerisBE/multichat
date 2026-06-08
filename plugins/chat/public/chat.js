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
const toggleTwitch = document.getElementById('toggle-twitch');
const toggleYoutube = document.getElementById('toggle-youtube');
const toggleTimestamps = document.getElementById('toggle-timestamps');

// Chargement des paramètres sauvegardés (ou valeurs par défaut)
let chatSettings = JSON.parse(localStorage.getItem('focal_chat_settings')) || {
    fontSize: 16,
    showTwitch: true,
    showYoutube: true,
    showTimestamps: false
};

// ⚡ Rétrocompatibilité : Si l'utilisateur avait une ancienne sauvegarde, on injecte les nouvelles clés
if (chatSettings.showTwitch === undefined) {
    chatSettings.showTwitch = true;
    chatSettings.showYoutube = true;
}

function applySettings() {
    // Application de la taille de police
    messagesUl.style.setProperty('--chat-font-size', `${chatSettings.fontSize}px`);
    fontSizeDisplay.textContent = `${chatSettings.fontSize}px`;
    fontSizeSlider.value = chatSettings.fontSize;

    // Filtrage Twitch
    toggleTwitch.checked = chatSettings.showTwitch;
    if (chatSettings.showTwitch) messagesUl.classList.remove('hide-twitch');
    else messagesUl.classList.add('hide-twitch');

    // Filtrage YouTube
    toggleYoutube.checked = chatSettings.showYoutube;
    if (chatSettings.showYoutube) messagesUl.classList.remove('hide-youtube');
    else messagesUl.classList.add('hide-youtube');

    // Horodatage
    toggleTimestamps.checked = chatSettings.showTimestamps;
    if (chatSettings.showTimestamps) messagesUl.classList.add('show-timestamps');
    else messagesUl.classList.remove('show-timestamps');

    // Sauvegarde
    localStorage.setItem('focal_chat_settings', JSON.stringify(chatSettings));
    
    // Force un défilement vers le bas en cas de masquage massif de messages
    messagesUl.scrollTop = messagesUl.scrollHeight;
}

// Initialisation au démarrage
applySettings();

// Écouteurs du panneau
settingsBtn.addEventListener('click', () => settingsPanel.classList.toggle('hidden'));
closeSettingsBtn.addEventListener('click', () => settingsPanel.classList.add('hidden'));

fontSizeSlider.addEventListener('input', (e) => {
    chatSettings.fontSize = e.target.value;
    applySettings();
});
toggleTwitch.addEventListener('change', (e) => {
    chatSettings.showTwitch = e.target.checked;
    applySettings();
});
toggleYoutube.addEventListener('change', (e) => {
    chatSettings.showYoutube = e.target.checked;
    applySettings();
});
toggleTimestamps.addEventListener('change', (e) => {
    chatSettings.showTimestamps = e.target.checked;
    applySettings();
});

// ==========================================================================
// 💬 GESTION DES MESSAGES ENTRANTS
// ==========================================================================

appCore.socket.on('chat-message', (msg) => {
    if (!messageTemplate || !messagesUl) return;

    const clone = document.importNode(messageTemplate.content, true);
    const li = clone.querySelector('.message-item');

    li.classList.add(msg.platform);
    appCore.applyPlatformStyle(li, msg.platform);

    // 🕒 Formatage de l'horodatage
    const timeSpan = li.querySelector('.msg-time');
    if (msg.timestamp) {
        const date = new Date(msg.timestamp);
        timeSpan.textContent = date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    }

    const authorSpan = li.querySelector('.msg-author');
    authorSpan.textContent = msg.author;
    if (msg.color) authorSpan.style.color = msg.color;

    // Détermination de la mise en avant
    if (msg.isHighlight && msg.meta) {
        li.classList.add('highlight-card-item');
        li.classList.add(`highlight-${msg.meta.type}`);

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
            textContainer.textContent = "A soutenu le stream !";
            textContainer.className = 'msg-text highlight-text-empty';
        }
    } else {
        li.querySelector('.msg-text').textContent = msg.text;
    }

    const isUserAtBottom = (messagesUl.scrollHeight - messagesUl.scrollTop - messagesUl.clientHeight) <= SCROLL_THRESHOLD;
    messagesUl.appendChild(li);

    if (isUserAtBottom) {
        messagesUl.scrollTop = messagesUl.scrollHeight;
    }
});
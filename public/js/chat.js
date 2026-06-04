// --- LOGIQUE CLIENT - CHAT COMBINÉ (Allégée via AppCore) ---

const messagesUl = document.getElementById('messages');
const messageTemplate = document.getElementById('message-item-template');
const SCROLL_THRESHOLD = 50;

// Utilisation du socket centralisé d'AppCore
appCore.socket.on('chat-message', (msg) => {
    if (!messageTemplate || !messagesUl) return;

    const clone = document.importNode(messageTemplate.content, true);
    const li = clone.querySelector('.message-item');

    li.classList.add(msg.platform);
    
    // Application dynamique des icônes via AppCore
    appCore.applyPlatformStyle(li, msg.platform);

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
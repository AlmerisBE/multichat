// --- LOGIQUE CLIENT - CHAT COMBINÉ ---

const socket = io();
const messagesUl = document.getElementById('messages');
const messageTemplate = document.getElementById('message-item-template');

// Réception d'un nouveau message de discussion en temps réel
socket.on('chat-message', (msg) => {
    // CLONAGE DU TEMPLATE HTML
    const clone = document.importNode(messageTemplate.content, true);
    const li = clone.querySelector('.message-item');

    // Configuration des classes CSS spécifiques à la plateforme (twitch / youtube)
    li.classList.add(msg.platform);
    
    const iconClass = msg.platform === 'twitch' ? 'bi-twitch' : 'bi-youtube';
    clone.querySelector('.platform-badge').classList.add(msg.platform);
    clone.querySelector('.platform-icon').classList.add(iconClass);

    // INJECTION SÉCURISÉE DES DONNÉES
    const authorSpan = clone.querySelector('.msg-author');
    authorSpan.textContent = msg.author;
    
    // Application de la couleur fournie par l'API (Twitch) si elle existe
    if (msg.color) {
        authorSpan.style.color = msg.color;
    }

    // Le texte du message
    clone.querySelector('.msg-text').textContent = msg.text;

    // INJECTION DU CLONE DANS LE CHAT
    messagesUl.appendChild(clone);

    // Défilement automatique vers le bas pour suivre la discussion
    messagesUl.scrollTop = messagesUl.scrollHeight;
});

// Détection et application du mode OBS
const urlParams = new URLSearchParams(window.location.search);
if (urlParams.get('obs') === 'true') {
    document.body.classList.add('obs-mode');
}
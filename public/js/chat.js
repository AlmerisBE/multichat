// --- LOGIQUE CLIENT - CHAT COMBINÉ ---

const socket = io();
const messagesUl = document.getElementById('messages');
const messageTemplate = document.getElementById('message-item-template');

// Seuil de pixels pour considérer que l'utilisateur est ancré en bas du chat
const SCROLL_THRESHOLD = 50;

// Réception d'un nouveau message de discussion en temps réel
socket.on('chat-message', (msg) => {
    if (!messageTemplate || !messagesUl) return;

    // 1. CLONAGE DU TEMPLATE HTML
    const clone = document.importNode(messageTemplate.content, true);
    const li = clone.querySelector('.message-item');

    // Configuration des classes CSS spécifiques à la plateforme (twitch / youtube)
    li.classList.add(msg.platform);
    
    const iconClass = msg.platform === 'twitch' ? 'bi-twitch' : 'bi-youtube';
    li.querySelector('.platform-badge').classList.add(msg.platform);
    li.querySelector('.platform-icon').classList.add(iconClass);

    // 2. INJECTION SÉCURISÉE DES DONNÉES (Anti-XSS)
    const authorSpan = li.querySelector('.msg-author');
    authorSpan.textContent = msg.author;
    
    // Application de la couleur fournie par l'API (Twitch) si elle existe
    if (msg.color) {
        authorSpan.style.color = msg.color;
    }

    // Le texte du message
    li.querySelector('.msg-text').textContent = msg.text;

    // 3. GESTION DU SMART AUTO-SCROLL
    // On vérifie si l'utilisateur est déjà tout en bas du conteneur avant d'ajouter le message
    const isUserAtBottom = (messagesUl.scrollHeight - messagesUl.scrollTop - messagesUl.clientHeight) <= SCROLL_THRESHOLD;

    // Injection du véritable élément LI extrait du fragment
    messagesUl.appendChild(li);

    // Si le modérateur ou le streamer n'a pas scrollé vers le haut, on suit la discussion
    if (isUserAtBottom) {
        messagesUl.scrollTop = messagesUl.scrollHeight;
    }
});

// ==========================================================================
// 🔴 LOGIQUE DE NAVIGATION ET CONTROLE DU STATUS "ON AIR" (Mode OBS)
// ==========================================================================
document.addEventListener("DOMContentLoaded", () => {
    // Application de l'état d'affichage pour les docks OBS
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('obs') === 'true') {
        document.body.classList.add('obs-mode');
    }

    const onAirBtn = document.getElementById('onair-toggle');
    const onAirLabel = onAirBtn?.querySelector('.onair-label');

    if (!onAirBtn) return;

    // 1. Clic manuel sur le Toggle (Bouton d'override)
    onAirBtn.addEventListener('click', async () => {
        try {
            onAirBtn.disabled = true; // Évite le spam-click
            const response = await fetch('/api/onair/toggle', { method: 'POST' });
            if (!response.ok) throw new Error("Échec de la synchronisation de l'état");
        } catch (err) {
            console.error("[UI] Erreur lors du toggle On Air :", err.message);
        } finally {
            onAirBtn.disabled = false;
        }
    });

    // 2. Écoute des mises à jour en temps réel propagées par le serveur
    socket.on('onair-status-update', (data) => {
        if (data.isOnAir) {
            onAirBtn.classList.add('active');
            if (onAirLabel) onAirLabel.textContent = "🔴 ON AIR";
        } else {
            onAirBtn.classList.remove('active');
            if (onAirLabel) onAirLabel.textContent = "⚫ VEILLE";
        }
    });
});
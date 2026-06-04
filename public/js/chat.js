// --- LOGIQUE CLIENT - CHAT COMBINÉ ---

const socket = io();
const messagesUl = document.getElementById('messages');
const messageTemplate = document.getElementById('message-item-template');

// Seuil de pixels pour considérer que l'utilisateur est ancré en bas du chat
const SCROLL_THRESHOLD = 50;

// Réception d'un nouveau message de discussion en temps réel
// Réception unifiée et POO des messages du chat
socket.on('chat-message', (msg) => {
    if (!messageTemplate || !messagesUl) return;

    const clone = document.importNode(messageTemplate.content, true);
    const li = clone.querySelector('.message-item');

    li.classList.add(msg.platform);
    
    const iconClass = msg.platform === 'twitch' ? 'bi-twitch' : 'bi-youtube';
    li.querySelector('.platform-badge').classList.add(msg.platform);
    li.querySelector('.platform-icon').classList.add(iconClass);

    const authorSpan = li.querySelector('.msg-author');
    authorSpan.textContent = msg.author;
    
    if (msg.color) {
        authorSpan.style.color = msg.color;
    }

    // 🎯 DÉTERMINATION DE LA MISE EN AVANT SUR PARAMÈTRE INJECTÉ (Twitch & YouTube)
    if (msg.isHighlight && msg.meta) {
        // Classe générique de mise en avant
        li.classList.add('highlight-card-item');
        // Sous-classe spécifique pour appliquer les couleurs thématiques (ex: highlight-superchat, highlight-twitch_cheer)
        li.classList.add(`highlight-${msg.meta.type}`);

        // Fabrication dynamique du badge d'interaction s'il y a un montant ou détail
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
        // Message classique standard
        li.querySelector('.msg-text').textContent = msg.text;
    }

    const isUserAtBottom = (messagesUl.scrollHeight - messagesUl.scrollTop - messagesUl.clientHeight) <= SCROLL_THRESHOLD;
    messagesUl.appendChild(li);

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
            if (onAirLabel) onAirLabel.textContent = "ON AIR";
        } else {
            onAirBtn.classList.remove('active');
            if (onAirLabel) onAirLabel.textContent = "VEILLE";
        }
    });
});
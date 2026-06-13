// --- LOGIQUE CLIENT - FLUX D'ACTIVITÉ (Allégée via AppCore) ---

const activityList = document.getElementById('activity-list');
const eventTemplate = document.getElementById('event-card-template');

const typeLabels = {
    'sub': 'Abonnement',
    'sub_gift': 'Abonnement Offert',
    'cheer': 'Bits / Cheers',
    'redeem': 'Points de Chaîne',
    'superchat': 'Super Chat',
    'live_online': 'Flux en Ligne',
    'live_offline': 'Flux hors Ligne'
};

// ==========================================================================
// ⏱️ GESTION DU TEMPS RELATIF
// ==========================================================================

function getRelativeTime(timestamp) {
    const diffMs = Math.max(0, Date.now() - timestamp);
    const minutes = Math.floor(diffMs / 60000);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);

    if (minutes === 0) return "À l'instant";
    if (minutes < 60) return `Il y a ${minutes} min`;
    if (hours < 24) return `Il y a ${hours} h`;
    return `Il y a ${days} j`;
}

function updateAllEventTimes() {
    if (!activityList) return;
    const cards = activityList.getElementsByClassName('event-card');
    Array.from(cards).forEach(card => {
        const ts = card.getAttribute('data-timestamp');
        if (ts) {
            card.querySelector('.event-time').textContent = appCore.time.formatRelative(parseInt(ts));
        }
    });
}

// Actualise l'affichage des temps toutes les 30 secondes
setInterval(updateAllEventTimes, 30000);

// ==========================================================================
// 🔔 GESTION DES ÉVÉNEMENTS
// ==========================================================================

// Réception de l'historique via le socket central d'AppCore
appCore.socket.on('activity-history', (events) => {
    activityList.innerHTML = ''; 
    events.forEach(event => appendEvent(event, false));
});

appCore.socket.on('new-stream-event', (event) => {
    appendEvent(event, true);
});

function appendEvent(event, isNew = false) {
    if (!eventTemplate) return;

    const clone = document.importNode(eventTemplate.content, true);
    const eventCard = clone.querySelector('.event-card');

    // ⚡ On stocke le timestamp brut dans le HTML pour que la boucle puisse le relire
    eventCard.setAttribute('data-timestamp', event.timestamp);
    eventCard.classList.add(`type-${event.type}`);

    // Calcul de la date complète pour l'info-bulle
    const date = new Date(event.timestamp);
    const absoluteTimeString = appCore.time.parse(event.timestamp).toLocaleString(navigator.language, { 
        day: '2-digit', month: 'short', 
        hour: '2-digit', minute: '2-digit', second: '2-digit' 
    });
    
    const label = typeLabels[event.type] || event.type;

    // Utilisation du gestionnaire de style de plateforme d'AppCore
    appCore.applyPlatformStyle(eventCard, event.platform);
    
    eventCard.querySelector('.event-type-badge').textContent = appCore.i18n.t(`activity.type_${event.type}`);
    eventCard.querySelector('.event-user').textContent = event.username;
    
    if (event.detail_text) {
        eventCard.querySelector('.event-detail').textContent = ` — ${event.detail_text}`;
    }

    // ⚡ Application du temps relatif et de l'info-bulle (tooltip)
    const timeElement = eventCard.querySelector('.event-time');
    timeElement.textContent = getRelativeTime(event.timestamp);
    timeElement.setAttribute('title', absoluteTimeString); // L'attribut title génère la bulle native !

    if (isNew) {
        activityList.insertBefore(eventCard, activityList.firstChild);
        if (activityList.children.length > 50) activityList.lastChild.remove();
    } else {
        activityList.appendChild(eventCard);
    }
}
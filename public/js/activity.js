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

    eventCard.classList.add(`type-${event.type}`);

    const date = new Date(event.timestamp);
    const timeString = date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    
    const label = typeLabels[event.type] || event.type;

    // Utilisation du gestionnaire de style de plateforme d'AppCore
    appCore.applyPlatformStyle(eventCard, event.platform);
    
    eventCard.querySelector('.event-type-badge').textContent = label;
    eventCard.querySelector('.event-user').textContent = event.username;
    
    if (event.detail_text) {
        eventCard.querySelector('.event-detail').textContent = ` — ${event.detail_text}`;
    }

    eventCard.querySelector('.event-time').textContent = timeString;

    if (isNew) {
        activityList.insertBefore(eventCard, activityList.firstChild);
        if (activityList.children.length > 50) activityList.lastChild.remove();
    } else {
        activityList.appendChild(eventCard);
    }
}
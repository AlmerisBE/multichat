// --- LOGIQUE CLIENT - FLUX D'ACTIVITÉ ---

const socket = io();
const activityList = document.getElementById('activity-list');
const eventTemplate = document.getElementById('event-card-template');

// Dictionnaire de traduction lisible pour l'utilisateur
const typeLabels = {
    'sub': 'Abonnement',
    'sub_gift': 'Abonnement Offert',
    'cheer': 'Bits / Cheers',
    'redeem': 'Points de Chaîne',
    'superchat': 'Super Chat'
};

// 1. Réception de l'historique au démarrage ou rafraîchissement
socket.on('activity-history', (events) => {
    activityList.innerHTML = ''; // Reset de la vue
    events.forEach(event => appendEvent(event, false));
});

// 2. Réception d'un nouvel événement en temps réel
socket.on('new-stream-event', (event) => {
    appendEvent(event, true);
});

/**
 * Fabrique et injecte la carte dans le DOM en clonant le template HTML
 */
function appendEvent(event, isNew = false) {
    // CLONAGE DU TEMPLATE
    const clone = document.importNode(eventTemplate.content, true);
    const li = clone.querySelector('.event-card');

    // Configuration de la classe css de type (ex: type-redeem, type-sub)
    li.classList.add(`type-${event.type}`);

    // Traitement du temps
    const date = new Date(event.timestamp);
    const timeString = date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    
    // Extraction des textes du dictionnaire
    const label = typeLabels[event.type] || event.type;
    const iconClass = event.platform === 'twitch' ? 'bi-twitch' : 'bi-youtube';

    // REMPLISSAGE DU COMPOSANT HTML (Sécurisé avec textContent)
    clone.querySelector('.platform-badge').classList.add(event.platform);
    clone.querySelector('.platform-icon').classList.add(iconClass);
    clone.querySelector('.event-type-badge').textContent = label;
    clone.querySelector('.event-user').textContent = event.username;
    
    // Affichage conditionnel du détail s'il existe
    if (event.detail_text) {
        clone.querySelector('.event-detail').textContent = ` — ${event.detail_text}`;
    }

    clone.querySelector('.event-time').textContent = timeString;

    // INJECTION DANS LE VRAI DOM
    if (isNew) {
        activityList.insertBefore(clone, activityList.firstChild); // Le plus récent en haut
        // Limite l'affichage à 50 éléments maximum à l'écran en live
        if (activityList.children.length > 50) {
            activityList.lastChild.remove();
        }
    } else {
        activityList.appendChild(clone); // Historique descendant
    }
}

// Détection du mode OBS
const urlParams = new URLSearchParams(window.location.search);
if (urlParams.get('obs') === 'true') {
    document.body.classList.add('obs-mode');
}
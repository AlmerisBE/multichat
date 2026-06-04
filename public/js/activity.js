// --- LOGIQUE CLIENT - FLUX D'ACTIVITÉ ---

const socket = io();
const activityList = document.getElementById('activity-list');
const eventTemplate = document.getElementById('event-card-template');

// Dictionnaire de traduction de la charte Almeris
const typeLabels = {
    'sub': 'Abonnement',
    'sub_gift': 'Abonnement Offert',
    'cheer': 'Bits / Cheers',
    'redeem': 'Points de Chaîne',
    'superchat': 'Super Chat',
    'live_online': 'Flux en Ligne',
    'live_offline': 'Flux hors Ligne'
};

// 1. Réception de l'historique au démarrage ou au rafraîchissement
socket.on('activity-history', (events) => {
    activityList.innerHTML = ''; // Réinitialisation complète de la vue
    events.forEach(event => appendEvent(event, false));
});

// 2. Réception d'un nouvel événement système ou d'interaction en temps réel
socket.on('new-stream-event', (event) => {
    appendEvent(event, true);
});

/**
 * Fabrique et injecte la carte dans le DOM en clonant le template HTML
 */
function appendEvent(event, isNew = false) {
    if (!eventTemplate) return;

    // Clonage structurel du template isolé
    const clone = document.importNode(eventTemplate.content, true);
    const eventCard = clone.querySelector('.event-card');

    // Configuration de la classe thématique CSS (ex: type-redeem, type-sub)
    eventCard.classList.add(`type-${event.type}`);

    // Traitement et formatage de l'horodatage local
    const date = new Date(event.timestamp);
    const timeString = date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    
    const label = typeLabels[event.type] || event.type;
    const iconClass = event.platform === 'twitch' ? 'bi-twitch' : 'bi-youtube';

    // Remplissage sécurisé du composant HTML (Protection stricte XSS via textContent)
    eventCard.querySelector('.platform-badge').classList.add(event.platform);
    eventCard.querySelector('.platform-icon').classList.add(iconClass);
    eventCard.querySelector('.event-type-badge').textContent = label;
    eventCard.querySelector('.event-user').textContent = event.username;
    
    // Remplissage conditionnel du détail de l'interaction
    if (event.detail_text) {
        eventCard.querySelector('.event-detail').textContent = ` — ${event.detail_text}`;
    }

    eventCard.querySelector('.event-time').textContent = timeString;

    // Insertion chirurgicale dans le DOM actif
    if (isNew) {
        activityList.insertBefore(eventCard, activityList.firstChild); // Placement en tête de liste
        
        // Limite stricte à 50 éléments pour optimiser les performances de la RAM en live
        if (activityList.children.length > 50) {
            activityList.lastChild.remove();
        }
    } else {
        activityList.appendChild(eventCard); // Rendu de l'historique descendant
    }
}

// ==========================================================================
// 🔴 LOGIQUE DE NAVIGATION ET CONTRÔLE DU STATUT "ON AIR" (Mode OBS)
// ==========================================================================
document.addEventListener("DOMContentLoaded", () => {
    // Gestion de l'état d'affichage pour les docks OBS
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('obs') === 'true') {
        document.body.classList.add('obs-mode');
    }

    const onAirBtn = document.getElementById('onair-toggle');
    const onAirLabel = onAirBtn?.querySelector('.onair-label');

    if (!onAirBtn) return;

    // 1. Déclenchement manuel de l'état général (Bouton d'override)
    onAirBtn.addEventListener('click', async () => {
        try {
            onAirBtn.disabled = true; // Protection contre le spam-click
            const response = await fetch('/api/onair/toggle', { method: 'POST' });
            if (!response.ok) throw new Error("Échec de la synchronisation de l'état");
        } catch (err) {
            console.error("[UI] Erreur lors du toggle On Air :", err.message);
        } finally {
            onAirBtn.disabled = false;
        }
    });

    // 2. Écoute active des mises à jour d'état propagées par le serveur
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
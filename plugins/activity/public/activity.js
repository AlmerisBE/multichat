// --- LOGIQUE CLIENT - FLUX D'ACTIVITÉ (Sécurisée & i18n) ---

document.addEventListener('DOMContentLoaded', async () => {
    // ⚡ VITAL : On attend le chargement complet d'AppCore et de son dictionnaire i18n
    await appCore.isReady;

    const activityList = document.getElementById('activity-list');
    const eventTemplate = document.getElementById('event-card-template');

    // ==========================================================================
    // ⏱️ GESTION DU TEMPS RELATIF
    // ==========================================================================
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
    // 🔔 GESTION DES ÉVÉNEMENTS NETWERK
    // ==========================================================================
    appCore.socket.on('activity-history', (events) => {
        if (activityList) activityList.innerHTML = ''; 
        events.forEach(event => appendEvent(event, false));
    });

    appCore.socket.on('new-stream-event', (event) => {
        appendEvent(event, true);
    });

    function appendEvent(event, isNew = false) {
        if (!eventTemplate || !activityList) return;

        const clone = document.importNode(eventTemplate.content, true);
        const eventCard = clone.querySelector('.event-card');

        eventCard.setAttribute('data-timestamp', event.timestamp);
        eventCard.classList.add(`type-${event.type}`);

        // Calcul de la date complète locale pour l'info-bulle
        const absoluteTimeString = appCore.time.parse(event.timestamp).toLocaleString(navigator.language, { 
            day: '2-digit', month: 'short', 
            hour: '2-digit', minute: '2-digit', second: '2-digit' 
        });
        
        // ⚡ CORRECTION SÉCURISÉE : Traduction insensible à la casse de la clé d'activité
        const label = appCore.i18n.t(`activity.${event.type}`) || appCore.i18n.t(`activity.${event.type.toUpperCase()}`);

        appCore.applyPlatformStyle(eventCard, event.platform);
        
        eventCard.querySelector('.event-type-badge').textContent = label;
        eventCard.querySelector('.event-user').textContent = event.username;
        
        if (event.detail_text) {
            eventCard.querySelector('.event-detail').textContent = ` — ${event.detail_text}`;
        }

        const timeElement = eventCard.querySelector('.event-time');
        timeElement.textContent = appCore.time.formatRelative(event.timestamp);
        timeElement.setAttribute('title', absoluteTimeString);

        if (isNew) {
            activityList.insertBefore(eventCard, activityList.firstChild);
            if (activityList.children.length > 50) activityList.lastChild.remove();
        } else {
            activityList.appendChild(eventCard);
        }
    }
});
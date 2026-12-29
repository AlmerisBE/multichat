// --- LOGIQUE CLIENT - FLUX D'ACTIVITÉ (Sécurisée & i18n, sans course critique Socket.IO) ---

let isActivityReady = false;
let bufferedHistory = null;
const bufferedNewEvents = [];

// ⚡ Écouteurs attachés immédiatement dès le chargement du script (avant les requêtes HTTP d'AppCore)
appCore.socket.on('activity-history', (events) => {
    const safeEvents = Array.isArray(events) ? events : [];
    if (!isActivityReady) {
        bufferedHistory = safeEvents;
        bufferedNewEvents.length = 0;
        return;
    }
    renderActivityHistory(safeEvents);
});

appCore.socket.on('new-stream-event', (event) => {
    if (!event) return;
    if (!isActivityReady) {
        bufferedNewEvents.push(event);
        return;
    }
    appendEvent(event, true);
});

let activityList = null;
let eventTemplate = null;

function resolveEventTypeLabel(rawType) {
    if (!rawType) return 'Event';
    const lowerKey = `activity.type_${String(rawType).toLowerCase()}`;
    const lowerVal = appCore.i18n.t(lowerKey);
    if (lowerVal && lowerVal !== `[${lowerKey}]`) return lowerVal;

    const upperKey = `activity.TYPE_${String(rawType).toUpperCase()}`;
    const upperVal = appCore.i18n.t(upperKey);
    if (upperVal && upperVal !== `[${upperKey}]`) return upperVal;

    return String(rawType);
}

function renderActivityHistory(events) {
    if (!activityList) return;
    activityList.innerHTML = '';
    events.forEach(event => appendEvent(event, false));
}

function appendEvent(event, isNew = false) {
    if (!eventTemplate || !activityList || !event) return;

    const clone = document.importNode(eventTemplate.content, true);
    const eventCard = clone.querySelector('.event-card');

    eventCard.setAttribute('data-timestamp', event.timestamp);
    if (event.type) {
        eventCard.classList.add(`type-${event.type}`);
    }

    const absoluteTimeString = appCore.time.parse(event.timestamp).toLocaleString(navigator.language, {
        day: '2-digit', month: 'short',
        hour: '2-digit', minute: '2-digit', second: '2-digit'
    });

    const label = resolveEventTypeLabel(event.type);
    appCore.applyPlatformStyle(eventCard, event.platform);

    eventCard.querySelector('.event-type-badge').textContent = label;
    eventCard.querySelector('.event-user').textContent = event.username || '';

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

document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady;

    activityList = document.getElementById('activity-list');
    eventTemplate = document.getElementById('event-card-template');
    isActivityReady = true;

    if (bufferedHistory !== null) {
        renderActivityHistory(bufferedHistory);
        bufferedHistory = null;
    }
    while (bufferedNewEvents.length > 0) {
        appendEvent(bufferedNewEvents.shift(), true);
    }

    function updateAllEventTimes() {
        if (!activityList) return;
        const cards = activityList.getElementsByClassName('event-card');
        Array.from(cards).forEach(card => {
            const ts = card.getAttribute('data-timestamp');
            if (ts) {
                card.querySelector('.event-time').textContent = appCore.time.formatRelative(parseInt(ts, 10));
            }
        });
    }

    setInterval(updateAllEventTimes, 30000);
});
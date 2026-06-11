let allViewers = [];
const searchInput = document.getElementById('search');
const totalCountSpan = document.getElementById('total-count');
const viewersGrid = document.getElementById('viewers-grid');
const viewerTemplate = document.getElementById('viewer-row-template');
const liveViewersCountSpan = document.getElementById('live-viewers-count');

// ⚡ Écoute des données analytiques en temps réel envoyées par le serveur
appCore.socket.on('stream-metrics-update', (data) => {
    if (!liveViewersCountSpan || data.totalViewers === undefined) return;
    
    // Mise à jour du chiffre brut
    liveViewersCountSpan.textContent = data.totalViewers;
    
    // Calcul dynamique du taux d'engagement
    const activeCount = allViewers.length;
    const engagementRate = data.totalViewers > 0 
        ? Math.round((activeCount / data.totalViewers) * 100) 
        : 0;
        
    // Mise à jour de l'info-bulle
    liveViewersCountSpan.setAttribute('title', `Taux d'engagement : ${engagementRate}% (Calculé sur ${activeCount} chatteurs actifs)`);
});

appCore.socket.on('member-list-update', (data) => {
    allViewers = data.viewers || data; 
    if (totalCountSpan) {
        totalCountSpan.textContent = data.count !== undefined ? data.count : allViewers.length;
    }
    renderList(allViewers);
});

function renderList(viewers) {
    if (!viewersGrid || !viewerTemplate) return;

    viewersGrid.innerHTML = '';
    const sortedViewers = [...viewers].sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));

    sortedViewers.forEach(viewer => {
        const clone = document.importNode(viewerTemplate.content, true);
        const viewerCard = clone.querySelector('.viewer-card');
        
        viewerCard.setAttribute('data-name', viewer.name.toLowerCase());
        if (viewer.lastSeen) viewerCard.setAttribute('data-timestamp', viewer.lastSeen);

        appCore.applyPlatformStyle(viewerCard, viewer.platform);
        viewerCard.querySelector('.viewer-name').textContent = viewer.name;

        viewersGrid.appendChild(viewerCard);
    });
    
    updateTimeTags();
    filterViewers(searchInput ? searchInput.value : '');
}

function updateTimeTags() {
    if (!viewersGrid) return;
    const cards = viewersGrid.getElementsByClassName('viewer-card');
    const now = Date.now();

    Array.from(cards).forEach(card => {
        const timestamp = card.getAttribute('data-timestamp');
        const tag = card.querySelector('.last-seen-tag');
        if (timestamp && tag) {
            const diffMs = Math.max(0, now - parseInt(timestamp));
            const minutesElapsed = Math.floor(diffMs / 60000);
            tag.textContent = minutesElapsed === 0 ? "(À l'instant)" : `(Il y a ${minutesElapsed} min)`;
        }
    });
}

setInterval(updateTimeTags, 30000);

function filterViewers(query) {
    if (!viewersGrid) return;
    const cleanQuery = query.toLowerCase().trim();
    const cards = viewersGrid.getElementsByClassName('viewer-card');
    Array.from(cards).forEach(card => {
        const name = card.getAttribute('data-name');
        if (!cleanQuery || name.includes(cleanQuery)) card.classList.remove('hidden');
        else card.classList.add('hidden');
    });
}

if (searchInput) {
    searchInput.addEventListener('input', (e) => filterViewers(e.target.value));
}
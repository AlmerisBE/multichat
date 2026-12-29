let allViewers = [];
let latestTotalViewers = null;
let isCoreReady = false;

const searchInput = document.getElementById('search');
const totalCountSpan = document.getElementById('total-count');
const viewersGrid = document.getElementById('viewers-grid');
const viewerTemplate = document.getElementById('viewer-row-template');
const liveViewersCountSpan = document.getElementById('live-viewers-count');

function updateEngagementDisplay() {
    if (!liveViewersCountSpan || latestTotalViewers === null) return;
    liveViewersCountSpan.textContent = latestTotalViewers;
    if (!isCoreReady) return;

    const activeCount = allViewers.length;
    const rawRate = latestTotalViewers > 0 ? Math.round((activeCount / latestTotalViewers) * 100) : 0;
    const engagementRate = Math.min(100, Math.max(0, rawRate));

    const tooltip = appCore.i18n.t('viewers.engagement_tooltip')
        .replace('{rate}', engagementRate)
        .replace('{count}', activeCount);
    liveViewersCountSpan.setAttribute('title', tooltip);
}

appCore.isReady.then(() => {
    isCoreReady = true;
    renderList(allViewers);
    updateEngagementDisplay();
});

// ⚡ Écoute immédiate des données analytiques en temps réel envoyées par le serveur
appCore.socket.on('stream-metrics-update', (data) => {
    if (!data || data.totalViewers === undefined) return;
    latestTotalViewers = data.totalViewers;
    updateEngagementDisplay();
});

appCore.socket.on('member-list-update', (data) => {
    const incoming = data?.viewers || data;
    allViewers = Array.isArray(incoming) ? incoming : [];
    if (totalCountSpan) {
        totalCountSpan.textContent = data?.count !== undefined ? data.count : allViewers.length;
    }
    if (isCoreReady) {
        renderList(allViewers);
        updateEngagementDisplay();
    }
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

    Array.from(cards).forEach(card => {
        const timestamp = card.getAttribute('data-timestamp');
        const tag = card.querySelector('.last-seen-tag');
        if (timestamp && tag) {
            // ⚡ Le formatteur renvoie "Il y a X min", on ajoute juste les parenthèses
            tag.textContent = `(${appCore.time.formatRelative(parseInt(timestamp))})`;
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
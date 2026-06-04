// --- LOGIQUE CLIENT - GESTION DES SPECTATEURS (Allégée via AppCore) ---

let allViewers = [];
const searchInput = document.getElementById('search');
const totalCountSpan = document.getElementById('total-count');
const usersGrid = document.getElementById('users-grid');
const userTemplate = document.getElementById('user-row-template');

// Écoute de la liste mise à jour via le socket central d'AppCore
appCore.socket.on('member-list-update', (data) => {
    allViewers = data.viewers || data; 
    if (totalCountSpan) {
        totalCountSpan.textContent = data.count !== undefined ? data.count : allViewers.length;
    }
    renderList(allViewers);
});

function renderList(viewers) {
    if (!usersGrid || !userTemplate) return;

    usersGrid.innerHTML = '';
    const sortedViewers = [...viewers].sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));

    sortedViewers.forEach(viewer => {
        const clone = document.importNode(userTemplate.content, true);
        const userCard = clone.querySelector('.user-card');
        
        userCard.setAttribute('data-name', viewer.name.toLowerCase());
        if (viewer.lastSeen) userCard.setAttribute('data-timestamp', viewer.lastSeen);

        // Liaison de style et icône via AppCore
        appCore.applyPlatformStyle(userCard, viewer.platform);
        userCard.querySelector('.user-name').textContent = viewer.name;

        usersGrid.appendChild(userCard);
    });
    
    updateTimeTags();
    filterUsers(searchInput ? searchInput.value : '');
}

function updateTimeTags() {
    if (!usersGrid) return;
    const cards = usersGrid.getElementsByClassName('user-card');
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

function filterUsers(query) {
    if (!usersGrid) return;
    const cleanQuery = query.toLowerCase().trim();
    const cards = usersGrid.getElementsByClassName('user-card');
    Array.from(cards).forEach(card => {
        const name = card.getAttribute('data-name');
        if (!cleanQuery || name.includes(cleanQuery)) card.classList.remove('hidden');
        else card.classList.add('hidden');
    });
}

if (searchInput) {
    searchInput.addEventListener('input', (e) => filterUsers(e.target.value));
}
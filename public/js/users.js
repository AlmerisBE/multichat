// --- LOGIQUE CLIENT - GESTION DES SPECTATEURS ---

const socket = io();
let allViewers = [];

const searchInput = document.getElementById('search');
const totalCountSpan = document.getElementById('total-count');
const usersGrid = document.getElementById('users-grid');
const userTemplate = document.getElementById('user-row-template');

socket.on('member-list-update', (data) => {
    allViewers = data.viewers || data; 
    totalCountSpan.textContent = data.count !== undefined ? data.count : allViewers.length;
    renderList(allViewers);
});

function renderList(viewers) {
    usersGrid.innerHTML = '';
    
    viewers.forEach(viewer => {
        const clone = document.importNode(userTemplate.content, true);
        const li = clone.querySelector('.user-card');
        
        li.setAttribute('data-name', viewer.name.toLowerCase());
        
        // 💡 CRUCIAL : On stocke le timestamp brut dans un attribut HTML data-*
        if (viewer.lastSeen) {
            li.setAttribute('data-timestamp', viewer.lastSeen);
        }

        const iconClass = viewer.platform === 'twitch' ? 'bi-twitch' : 'bi-youtube';
        clone.querySelector('.platform-badge').classList.add(viewer.platform);
        clone.querySelector('.platform-icon').classList.add(iconClass);
        clone.querySelector('.user-name').textContent = viewer.name;

        usersGrid.appendChild(clone);
    });
    
    // On lance un premier calcul immédiat des textes de temps
    updateTimeTags();
    filterUsers(searchInput.value);
}

/**
 * 🔥 NOUVEAU : Parcourt les cartes affichées pour actualiser le temps écoulé en direct
 */
function updateTimeTags() {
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

// ⏱️ NOUVEAU : Un timer client rafraîchit les labels de temps toutes les 30 secondes
setInterval(updateTimeTags, 30000);

function filterUsers(query) {
    const cleanQuery = query.toLowerCase().trim();
    const cards = usersGrid.getElementsByClassName('user-card');
    
    Array.from(cards).forEach(card => {
        const name = card.getAttribute('data-name');
        if (name.includes(cleanQuery)) {
            card.classList.remove('hidden');
        } else {
            card.classList.add('hidden');
        }
    });
}

searchInput.addEventListener('input', (e) => {
    filterUsers(e.target.value);
});

const urlParams = new URLSearchParams(window.location.search);
if (urlParams.get('obs') === 'true') {
    document.body.classList.add('obs-mode');
}
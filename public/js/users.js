// --- LOGIQUE CLIENT - GESTION DES SPECTATEURS ---

const socket = io();
let allViewers = [];

const searchInput = document.getElementById('search');
const totalCountSpan = document.getElementById('total-count');
const usersGrid = document.getElementById('users-grid');
const userTemplate = document.getElementById('user-row-template');

// Réception de la liste mise à jour en temps réel (ou au démarrage)
socket.on('member-list-update', (data) => {
    // Si le serveur renvoie l'ancien format d'array simple, ou le nouvel objet structuré :
    allViewers = data.viewers || data; 
    totalCountSpan.textContent = data.count !== undefined ? data.count : allViewers.length;
    
    renderList(allViewers);
});

/**
 * Génère et affiche le listing en clonant le template
 */
function renderList(viewers) {
    usersGrid.innerHTML = ''; // Nettoyage de la vue
    
    viewers.forEach(viewer => {
        // CLONAGE DU TEMPLATE
        const clone = document.importNode(userTemplate.content, true);
        const li = clone.querySelector('.user-card');
        
        // Stockage du nom en minuscule pour faciliter le filtrage ultérieur de la recherche
        li.setAttribute('data-name', viewer.name.toLowerCase());

        // Calcul et formatage du délai Last Seen (si renvoyé par le serveur, sinon "Actif")
        let timeText = "Actif";
        if (viewer.lastSeen) {
            const minutesElapsed = Math.floor((Date.now() - viewer.lastSeen) / 60000);
            timeText = minutesElapsed === 0 ? "À l'instant" : `Il y a ${minutesElapsed} min`;
        }

        // Configuration des icônes et styles
        const iconClass = viewer.platform === 'twitch' ? 'bi-twitch' : 'bi-youtube';
        clone.querySelector('.platform-badge').classList.add(viewer.platform);
        clone.querySelector('.platform-icon').classList.add(iconClass);

        // Remplissage sécurisé des données textuelles
        clone.querySelector('.user-name').textContent = viewer.name;
        clone.querySelector('.last-seen-tag').textContent = `(${timeText})`;

        // Injection dans l'élément parent
        usersGrid.appendChild(clone);
    });
    
    // On réapplique immédiatement le filtre de recherche si l'utilisateur tapait dedans
    filterUsers(searchInput.value);
}

/**
 * Filtre les cartes en fonction de la saisie dans l'Input
 */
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

// Écouteur sur le champ de recherche
searchInput.addEventListener('input', (e) => {
    filterUsers(e.target.value);
});

// Détection et application du mode OBS
const urlParams = new URLSearchParams(window.location.search);
if (urlParams.get('obs') === 'true') {
    document.body.classList.add('obs-mode');
}
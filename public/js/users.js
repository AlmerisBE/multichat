// --- LOGIQUE CLIENT - GESTION DES SPECTATEURS ---

const socket = io();
let allViewers = [];

const searchInput = document.getElementById('search');
const totalCountSpan = document.getElementById('total-count');
const usersGrid = document.getElementById('users-grid');
const userTemplate = document.getElementById('user-row-template');

// Réception de la liste mise à jour par le serveur
socket.on('member-list-update', (data) => {
    allViewers = data.viewers || data; 
    if (totalCountSpan) {
        totalCountSpan.textContent = data.count !== undefined ? data.count : allViewers.length;
    }
    renderList(allViewers);
});

/**
 * Construit et affiche la grille/liste des spectateurs actifs
 */
function renderList(viewers) {
    if (!usersGrid || !userTemplate) return;

    usersGrid.innerHTML = '';
    
    // 📊 OPTIMISATION : Tri descendant (Les plus actifs / récents en premier)
    const sortedViewers = [...viewers].sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));

    sortedViewers.forEach(viewer => {
        // Clonage structurel du template isolé
        const clone = document.importNode(userTemplate.content, true);
        const userCard = clone.querySelector('.user-card');
        
        userCard.setAttribute('data-name', viewer.name.toLowerCase());
        
        // Stockage du timestamp brut dans un attribut HTML data-*
        if (viewer.lastSeen) {
            userCard.setAttribute('data-timestamp', viewer.lastSeen);
        }

        const iconClass = viewer.platform === 'twitch' ? 'bi-twitch' : 'bi-youtube';
        userCard.querySelector('.platform-badge').classList.add(viewer.platform);
        userCard.querySelector('.platform-icon').classList.add(iconClass);
        userCard.querySelector('.user-name').textContent = viewer.name;

        // Injection de l'élément racine extrait du fragment
        usersGrid.appendChild(userCard);
    });
    
    // Premier calcul immédiat des tags temporels et application du filtre de recherche si actif
    updateTimeTags();
    filterUsers(searchInput ? searchInput.value : '');
}

/**
 * Parcourt les cartes affichées pour actualiser le temps écoulé en direct (Fix Temps Négatif intégré)
 */
function updateTimeTags() {
    if (!usersGrid) return;
    
    const cards = usersGrid.getElementsByClassName('user-card');
    const now = Date.now();

    Array.from(cards).forEach(card => {
        const timestamp = card.getAttribute('data-timestamp');
        const tag = card.querySelector('.last-seen-tag');
        
        if (timestamp && tag) {
            // Sécurité Math.max pour pallier le décalage d'horloge client/serveur
            const diffMs = Math.max(0, now - parseInt(timestamp));
            const minutesElapsed = Math.floor(diffMs / 60000);
            tag.textContent = minutesElapsed === 0 ? "(À l'instant)" : `(Il y a ${minutesElapsed} min)`;
        }
    });
}

// Rafraîchissement automatique des labels temporels toutes les 30 secondes
setInterval(updateTimeTags, 30000);

/**
 * Filtre les éléments à l'écran selon la saisie utilisateur
 */
function filterUsers(query) {
    if (!usersGrid) return;

    const cleanQuery = query.toLowerCase().trim();
    const cards = usersGrid.getElementsByClassName('user-card');
    
    Array.from(cards).forEach(card => {
        const name = card.getAttribute('data-name');
        if (!cleanQuery || name.includes(cleanQuery)) {
            card.classList.remove('hidden');
        } else {
            card.classList.add('hidden');
        }
    });
}

// Écouteur de saisie sur la barre de recherche
if (searchInput) {
    searchInput.addEventListener('input', (e) => {
        filterUsers(e.target.value);
    });
}

// ==========================================================================
// 🔴 LOGIQUE DE NAVIGATION ET CONTROLE DU STATUS "ON AIR" (Mode OBS)
// ==========================================================================
document.addEventListener("DOMContentLoaded", () => {
    // Application de la classe spécifique pour les docks OBS
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('obs') === 'true') {
        document.body.classList.add('obs-mode');
    }

    const onAirBtn = document.getElementById('onair-toggle');
    const onAirLabel = onAirBtn?.querySelector('.onair-label');

    if (!onAirBtn) return;

    // 1. Déclenchement manuel de l'état (Override)
    onAirBtn.addEventListener('click', async () => {
        try {
            onAirBtn.disabled = true; // Protection contre le spam-click
            const response = await fetch('/api/onair/toggle', { method: 'POST' });
            if (!response.ok) throw new Error("Échec de la bascule d'état");
        } catch (err) {
            console.error("[UI] Erreur lors du toggle On Air :", err.message);
        } finally {
            onAirBtn.disabled = false;
        }
    });

    // 2. Écoute des synchronisations d'état propagées par le serveur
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
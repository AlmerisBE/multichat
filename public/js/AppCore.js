/**
 * Almeris MultiChat - AppCore (Front-end Centralization)
 * Gère Socket.io, le bouton On Air et le dictionnaire visuel des plateformes.
 */
class AppCore {
    constructor() {
        this.socket = io();

        this.onAirBtn = document.getElementById('onair-toggle');
        this.onAirLabel = this.onAirBtn?.querySelector('.onair-label');

        this.platforms = {
            twitch: { icon: 'bi-twitch', color: '#6441A5' },
            youtube: { icon: 'bi-youtube', color: '#FF0000' }
        };

        if (this.onAirBtn) {
            this._setupOnAirManager();
        }

        // ⚡ Lancement de l'injection dynamique au boot
        this._loadNavbar();
    }

    /**
     * Charge la barre de navigation et applique les états dynamiques
     * @private
     */
    async _loadNavbar() {
        const placeholder = document.getElementById('navbar-placeholder');
        
        // Si aucun emplacement n'est prévu ou si on est dans OBS (optimisation réseau), on annule
        if (!placeholder || document.body.classList.contains('obs-mode')) return;

        try {
            const response = await fetch('/components/navbar.html');
            if (!response.ok) throw new Error("Fichier introuvable");
            
            const html = await response.text();
            placeholder.innerHTML = html;

            // 1. Détection dynamique de la page active
            const currentPath = window.location.pathname;
            const links = placeholder.querySelectorAll('.nav-link');
            
            links.forEach(link => {
                if (link.getAttribute('data-path') === currentPath) {
                    link.style.borderColor = 'var(--almeris-bright)';
                    link.style.color = '#fff';
                }
            });

            // 2. Câblage du bouton de déconnexion injecté
            this.logoutBtn = document.getElementById('logout-btn');
            if (this.logoutBtn) {
                this.logoutBtn.addEventListener('click', (e) => {
                    e.preventDefault();
                    this.handleLogout();
                });
            }

        } catch (err) {
            console.error("[AppCore] Échec de l'injection de la Navbar :", err);
        }
    }

    /**
     * Destructeur de session
     */
    async handleLogout() {
        try {
            if (this.logoutBtn) {
                this.logoutBtn.style.opacity = '0.5';
                this.logoutBtn.style.pointerEvents = 'none';
            }

            const response = await fetch('/api/auth/logout', { method: 'POST' });
            if (response.ok) {
                if (this.socket) this.socket.disconnect();
                window.location.href = '/login';
            }
        } catch (err) {
            console.error("[AppCore] Erreur déconnexion :", err);
        }
    }

    /**
     * Centralisation de la gestion du bouton de statut du flux
     * @private
     */
    _setupOnAirManager() {
        // A. Clic manuel sur le Toggle (Bouton d'override)
        this.onAirBtn.addEventListener('click', async () => {
            try {
                this.onAirBtn.disabled = true; // Protection contre le spam-click
                const response = await fetch('/api/onair/toggle', { method: 'POST' });
                if (!response.ok) throw new Error("Échec de la bascule d'état");
            } catch (err) {
                console.error("[AppCore] Erreur lors du toggle On Air :", err.message);
            } finally {
                this.onAirBtn.disabled = false;
            }
        });

        // B. Écoute des synchronisations d'état propagées par le serveur via Socket.io
        this.socket.on('onair-status-update', (data) => {
            this.updateOnAirUI(data.isOnAir);
        });
    }

    /**
     * Met à jour graphiquement le bouton On Air
     */
    updateOnAirUI(isOnAir) {
        if (!this.onAirBtn) return;
        
        if (isOnAir) {
            this.onAirBtn.classList.add('active');
            if (this.onAirLabel) this.onAirLabel.textContent = "ON AIR";
        } else {
            this.onAirBtn.classList.remove('active');
            if (this.onAirLabel) this.onAirLabel.textContent = "VEILLE";
        }
    }

    /**
     * Aide au formatage d'un élément HTML pour lui ajouter ses icônes de plateforme
     */
    applyPlatformStyle(element, platformName) {
        const config = this.platforms[platformName.toLowerCase()];
        if (!config || !element) return;

        const badge = element.querySelector('.platform-badge');
        const icon = element.querySelector('.platform-icon');

        if (badge) badge.classList.add(platformName.toLowerCase());
        if (icon) icon.classList.add(config.icon);
    }
}

// Export d'une instance unique globale (Singleton client)
window.appCore = new AppCore();
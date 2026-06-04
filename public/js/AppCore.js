/**
 * Almeris MultiChat - AppCore (Front-end Centralization)
 * Gère Socket.io, le bouton On Air et le dictionnaire visuel des plateformes.
 */
class AppCore {
    constructor() {
        // 1. Initialisation unique de Socket.io pour la page
        this.socket = io();

        // 2. Éléments du DOM pour le On Air
        this.onAirBtn = document.getElementById('onair-toggle');
        this.onAirLabel = this.onAirBtn?.querySelector('.onair-label');

        // Dictionnaire des plateformes pour éviter la répétition dans les modules
        this.platforms = {
            twitch: { icon: 'bi-twitch', color: '#6441A5' },
            youtube: { icon: 'bi-youtube', color: '#FF0000' }
        };

        // Lancement automatique du câblage On Air si le bouton est présent sur la page
        if (this.onAirBtn) {
            this._setupOnAirManager();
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
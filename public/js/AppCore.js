/**
 * ⏱️ Moteur de gestion temporelle universel
 * Force la norme ISO 8601 et convertit les heures UTC de la BDD vers le fuseau local du client.
 */
class TimeManager {
    parse(input) {
        if (!input) return new Date();
        
        // Cas 1 : Timestamp numérique (ex: Socket.io / Date.now())
        if (typeof input === 'number') return new Date(input);

        // Cas 2 : Chaîne brute SQLite (ex: "2026-06-12 18:50:00")
        if (typeof input === 'string') {
            let isoStr = input.trim();
            
            // Remplacement de l'espace par le T de la norme ISO
            if (isoStr.includes(' ') && !isoStr.includes('T')) {
                isoStr = isoStr.replace(' ', 'T');
            }
            
            // Sécurité : On force le tag UTC 'Z' si aucun fuseau n'est déclaré
            if (!isoStr.endsWith('Z') && !isoStr.match(/[+\-]\d{2}:\d{2}$/)) {
                isoStr += 'Z';
            }
            
            return new Date(isoStr);
        }
        return new Date(input);
    }

    formatTime(input) {
        return this.parse(input).toLocaleTimeString(navigator.language, { hour: '2-digit', minute: '2-digit' });
    }

    formatTimeWithSeconds(input) {
        return this.parse(input).toLocaleTimeString(navigator.language, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }

    formatDate(input) {
        return this.parse(input).toLocaleDateString(navigator.language, { day: '2-digit', month: '2-digit', year: 'numeric' });
    }

    formatDateTime(input) {
        return this.parse(input).toLocaleDateString(navigator.language, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    }

    formatDayName(input) {
        const str = this.parse(input).toLocaleDateString(navigator.language, { weekday: 'long' });
        return str.charAt(0).toUpperCase() + str.slice(1);
    }

    formatRelative(input) {
        const diffMs = Math.max(0, Date.now() - this.parse(input).getTime());
        const minutes = Math.floor(diffMs / 60000);
        const hours = Math.floor(minutes / 60);
        const days = Math.floor(hours / 24);

        // Récupération sécurisée du moteur de traduction
        const t = window.appCore && window.appCore.i18n ? window.appCore.i18n.t.bind(window.appCore.i18n) : (k) => k;

        if (minutes === 0) return t('time.just_now') !== '[time.just_now]' ? t('time.just_now') : "À l'instant";
        if (minutes < 60) return (t('time.mins_ago') !== '[time.mins_ago]' ? t('time.mins_ago') : `Il y a {m} min`).replace('{m}', minutes);
        if (hours < 24) return (t('time.hours_ago') !== '[time.hours_ago]' ? t('time.hours_ago') : `Il y a {h} h`).replace('{h}', hours);
        return (t('time.days_ago') !== '[time.days_ago]' ? t('time.days_ago') : `Il y a {d} j`).replace('{d}', days);
    }
}

/**
 * 🌍 Moteur d'Internationalisation (i18n)
 * Charge les fichiers JSON et traduit le DOM dynamiquement.
 */
class I18nManager {
    constructor() {
        // Détecte la langue sauvegardée, ou celle du navigateur (ex: 'fr-FR' devient 'fr')
        this.locale = localStorage.getItem('focal_lang') || navigator.language.split('-')[0] || 'fr';
        this.translations = {};
    }

    async init() {
        try {
            // ⚡ CORRECTION : On vérifie l'existence avec un HEAD ou on intercepte proprement l'erreur
            // pour éviter l'affichage de l'erreur rouge d'Express dans la console.
            let res = await fetch(`/locales/${this.locale}.json`, { method: 'GET' });
            
            if (!res.ok) {
                // Si la langue du navigateur n'existe pas, on force la langue par défaut sans lever d'exception
                this.locale = 'fr';
                res = await fetch(`/locales/fr.json`);
            }
            
            this.translations = await res.json();
            this.translateDOM(); 
        } catch (e) {
            // Fallback ultime de sécurité
            this.locale = 'fr';
            const res = await fetch(`/locales/fr.json`);
            this.translations = await res.json();
            this.translateDOM();
        }
    }

    /**
     * Récupère la traduction d'une clé (ex: "login.title")
     */
    t(key) {
        // Navigue dans l'objet JSON avec la notation pointée
        const text = key.split('.').reduce((obj, i) => obj ? obj[i] : null, this.translations);
        
        // Si la clé n'existe pas, on affiche la clé brute pour aider au débogage
        return text || `[${key}]`; 
    }

    /**
     * Scanne le DOM entier et remplace les textes via l'attribut data-i18n
     */
    translateDOM(rootElement = document) {
        rootElement.querySelectorAll('[data-i18n]').forEach(el => {
            const key = el.getAttribute('data-i18n');
            const translation = this.t(key);

            // Gestion spéciale pour les inputs (placeholder)
            if (el.tagName === 'INPUT' && el.hasAttribute('placeholder')) {
                el.placeholder = translation;
            } 
            // Gestion par défaut pour le texte interne
            else {
                el.textContent = translation;
            }
        });
    }

    /**
     * Permet de changer la langue à la volée
     */
    setLocale(langCode) {
        localStorage.setItem('focal_lang', langCode);
        window.location.reload(); // Recharge la page pour appliquer la nouvelle langue proprement
    }
}

/**
 * Almeris Focal - AppCore (Front-end Centralization)
 */
class AppCore {
    constructor() {
        this.socket = io();
        this.time = new TimeManager();
        this.i18n = new I18nManager();

        this.onAirBtn = document.getElementById('onair-toggle');
        this.onAirLabel = this.onAirBtn?.querySelector('.onair-label');
        this.platforms = {}; 

        this.isReady = this._initializeCore();
    }

    async _initializeCore() {
        await this.i18n.init();

        await this._loadPlatformManifest();
        
        if (this.onAirBtn) {
            this._setupOnAirManager();
        }
        await this._loadNavbar();
        return true;
    }

    /**
     * ⚡ Télécharge la liste dynamique des plateformes actives sur le backend
     */
    async _loadPlatformManifest() {
        try {
            // Mode OBS : On ignore cette sécurité d'authentification ou on gère autrement si besoin
            if (document.body.classList.contains('obs-mode')) return;

            const response = await fetch('/api/platforms/manifest');
            if (response.ok) {
                this.platforms = await response.json();

                // Injection des styles externes liés aux plateformes (Ex: Twitch.css)
                for (const [platformId, config] of Object.entries(this.platforms)) {
                    if (config.stylesheetUrl) {
                        // Empêcher l'injection en double si AppCore est rechargé
                        if (!document.querySelector(`link[href="${config.stylesheetUrl}"]`)) {
                            const link = document.createElement('link');
                            link.rel = 'stylesheet';
                            link.href = config.stylesheetUrl;
                            document.head.appendChild(link);
                        }
                    }
                }
            }
        } catch (err) {
            console.error("[AppCore] Échec du téléchargement du Manifeste :", err);
        }
    }

    /**
     * Affiche une notification flottante sur n'importe quel écran
     */
    showToast(message, isError = false) {
        // Supprime un éventuel toast précédent pour éviter l'empilement
        const existingToast = document.querySelector('.focal-toast');
        if (existingToast) existingToast.remove();

        const toast = document.createElement('div');
        toast.className = `focal-toast ${isError ? 'toast-error' : 'toast-success'}`;
        toast.innerHTML = `<i class="bi ${isError ? 'bi-exclamation-triangle-fill' : 'bi-check-circle-fill'}"></i> <span>${message}</span>`;
        
        document.body.appendChild(toast);
        
        // Force un reflow du DOM pour que la transition CSS s'exécute
        void toast.offsetWidth;
        toast.classList.add('show');
        
        // Disparition automatique après 4 secondes
        setTimeout(() => {
            toast.classList.remove('show');
            setTimeout(() => toast.remove(), 400); // Laisse le temps à l'animation de se terminer
        }, 4000);
    }

    /**
     * Charge la barre de navigation et applique les états dynamiques et filtres RBAC
     * @private
     */
    async _loadNavbar() {
        const placeholder = document.getElementById('navbar-placeholder');
        if (!placeholder || document.body.classList.contains('obs-mode')) return;

        try {
            const response = await fetch('/components/navbar.html');
            if (!response.ok) throw new Error("Fichier introuvable");
            
            const html = await response.text();
            placeholder.innerHTML = html;

            const [uiRes, permRes] = await Promise.all([
                fetch('/api/app/manifest'),
                fetch('/api/auth/permissions').catch(() => null)
            ]);

            let userPermissions = [];
            if (permRes && permRes.ok) {
                const rbacData = await permRes.json();
                userPermissions = rbacData.permissions || [];
            }
            const isSuperAdmin = userPermissions.includes('*');

            if (uiRes.ok) {
                this.uiManifest = await uiRes.json();
                const navContainer = placeholder.querySelector('nav');
                navContainer.innerHTML = ''; // Sécurité : on s'assure que le conteneur est vide
                
                const currentPath = window.location.pathname;
                const currentHash = window.location.hash;

                // 1. Filtrage strict (RBAC)
                const allowedItems = this.uiManifest.filter(item => {
                    if (item.requiredPermission && !isSuperAdmin && !userPermissions.includes(item.requiredPermission)) {
                        return false;
                    }
                    return true;
                });

                // 2. L'ordre absolu d'affichage des catégories demandé
                const categories = ['root', 'Outils en direct', 'Réglages', 'Statistiques', 'Administration', 'Mon compte'];

                // 3. Rendu
                categories.forEach(cat => {
                    const items = allowedItems.filter(i => i.category === cat).sort((a, b) => a.order - b.order);
                    
                    if (items.length > 0) {
                        // Injection du titre de catégorie traduit dynamiquement via i18n
                        if (cat !== 'root') {
                            const catLabel = document.createElement('div');
                            catLabel.className = 'nav-category';
                            
                            // Traduction de la catégorie (ex: nav.cat_live, nav.cat_settings)
                            const catKey = `nav.cat_${cat.toLowerCase().replace(' ', '_').replace('é', 'e')}`;
                            catLabel.textContent = this.i18n.t(catKey) !== `[${catKey}]` ? this.i18n.t(catKey) : cat;
                            
                            navContainer.appendChild(catLabel);
                        }

                        // Injection des liens
                        items.forEach(item => {
                            const a = document.createElement('a');
                            a.href = item.path;
                            a.className = 'nav-link';
                            a.setAttribute('data-path', item.path);
                            
                            // Traduction du nom du lien (ex: nav.link_chat, nav.link_viewers)
                            const linkKey = `nav.link_${item.id.toLowerCase().replace('-', '_')}`;
                            const displayName = this.i18n.t(linkKey) !== `[${linkKey}]` ? this.i18n.t(linkKey) : item.name;
                            
                            a.innerHTML = `${item.icon} ${displayName}`;

                            // Cas spécial pour le bouton Déconnexion
                            if (item.id === 'logout') {
                                a.id = 'logout-btn';
                                this.logoutBtn = a;
                                a.addEventListener('click', (e) => {
                                    e.preventDefault();
                                    this.handleLogout();
                                });
                            } else {
                                // Surbrillance active
                                const itemPath = item.path.split('#')[0];
                                const itemHash = item.path.split('#')[1] ? '#' + item.path.split('#')[1] : '';
                                
                                if (itemPath === currentPath) {
                                    if (!itemHash || itemHash === currentHash) {
                                        a.style.borderColor = 'var(--almeris-bright)';
                                        a.style.color = '#fff';
                                    }
                                }
                            }
                            navContainer.appendChild(a);
                        });
                    }
                });
                
                // 4. Injection du sélecteur de langue global en bas de la Sidebar
                const langContainer = document.createElement('div');
                langContainer.className = 'lang-selector-container';
                
                langContainer.innerHTML = `
                    <select class="lang-select" id="global-lang-select" aria-label="Changer de langue">
                        <option value="fr" ${this.i18n.locale === 'fr' ? 'selected' : ''}>🇫🇷 Français</option>
                        <option value="en" ${this.i18n.locale === 'en' ? 'selected' : ''}>🇺🇸 English</option>
                    </select>
                `;
                
                navContainer.appendChild(langContainer);

                // Écouteur pour changer la langue à la volée
                document.getElementById('global-lang-select').addEventListener('change', (e) => {
                    this.i18n.setLocale(e.target.value);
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
                const wasOnAir = this.onAirBtn.classList.contains('active');

                const response = await fetch('/api/onair/toggle', { method: 'POST' });
                if (!response.ok) throw new Error("Le serveur web ne répond pas.");
                
                const data = await response.json();
                this.updateOnAirUI(data.isOnAir);

                // ⚡ DÉTECTION DE L'ERREUR : Si l'utilisateur voulait allumer le flux mais qu'il est resté éteint
                if (!wasOnAir && !data.isOnAir) {
                    this.showToast("Impossible d'initier le direct. Vérifiez vos autorisations API.", true);
                }

            } catch (err) {
                console.error("[AppCore] Erreur lors du toggle On Air :", err.message);
                this.showToast(err.message, true);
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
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
            const cacheBuster = `?v=${Date.now()}`;
            // ⚡ Appel à la nouvelle API d'agrégation au lieu du fichier statique
            let res = await fetch(`/api/locales/${this.locale}${cacheBuster}`, { method: 'GET' });

            if (!res.ok) {
                this.locale = 'fr';
                res = await fetch(`/api/locales/fr${cacheBuster}`);
            }

            this.translations = await res.json();
            this.translateDOM();
        } catch (e) {
            this.locale = 'fr';
            const res = await fetch(`/api/locales/fr?v=${Date.now()}`);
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
        this._i18nLoaded = false;
        this._lastKnownOnAir = null;

        // ⚡ Écoute synchrone dès l'ouverture du socket pour ne jamais manquer l'état initial du serveur
        this.socket.on('onair-status-update', (data) => {
            if (data && typeof data.isOnAir === 'boolean') {
                this._lastKnownOnAir = data.isOnAir;
                if (this._i18nLoaded) {
                    this.updateOnAirUI(this._lastKnownOnAir);
                }
            }
        });

        this._setupObsNativeBridge();

        this.isReady = this._initializeCore();
    }

    _setupObsNativeBridge() {
        if (typeof window === 'undefined' || !window.obsstudio || !this.socket) return;
        window.addEventListener('obsStreamingStarted', () => {
            this.socket.emit('obs-streaming-state', { streaming: true });
        });
        window.addEventListener('obsStreamingStopped', () => {
            this.socket.emit('obs-streaming-state', { streaming: false });
        });
        this.socket.on('connect', () => {
            if (typeof window.obsstudio.getStatus === 'function') {
                try {
                    window.obsstudio.getStatus((status) => {
                        if (status && status.streaming) {
                            this.socket.emit('obs-streaming-state', { streaming: true });
                        }
                    });
                } catch (_) {}
            }
        });
    }

    isObsMode() {
        return Boolean(
            window.FOCAL_OBS_MODE ||
            document.documentElement.classList.contains('obs-layout') ||
            document.body?.classList.contains('obs-mode')
        );
    }

    async _initializeCore() {
        await this.i18n.init();
        this._i18nLoaded = true;
        if (this._lastKnownOnAir !== null) {
            this.updateOnAirUI(this._lastKnownOnAir);
        }

        await this._loadPlatformManifest();

        if (this.onAirBtn) {
            this._setupOnAirManager();
        }
        await this._loadNavbar();
        this._loadGlobalPluginScripts();
        this._setupMobileNav();
        return true;
    }

    /**
     * ⚡ Parcourt le manifeste UI et injecte les scripts globaux des plugins
     */
    _loadGlobalPluginScripts() {
        if (!this.uiManifest) return;

        this.uiManifest.forEach(item => {
            if (item.globalScripts && Array.isArray(item.globalScripts)) {
                item.globalScripts.forEach(src => {
                    // Évite de charger un script en double
                    if (!document.querySelector(`script[src="${src}"]`)) {
                        const script = document.createElement('script');
                        script.src = src;
                        script.async = true;
                        document.body.appendChild(script);
                    }
                });
            }
        });
    }

    /**
     * ⚡ Configure le menu Hamburger et l'Overlay pour les appareils mobiles
     * @private
     */
    _setupMobileNav() {
        const navbar = document.getElementById('navbar-placeholder');
        if (!navbar || this.isObsMode()) return;

        // 1. Création de l'Overlay (Fond sombre cliquable)
        const overlay = document.createElement('div');
        overlay.className = 'mobile-overlay';
        document.body.appendChild(overlay);

        // 2. Fonction de bascule (Toggle)
        const toggleMenu = () => {
            navbar.classList.toggle('mobile-open');
            overlay.classList.toggle('active');
        };

        // Fermer le menu si on clique dans le vide
        overlay.addEventListener('click', toggleMenu);

        // 3. Injection du bouton dans la barre de titre
        const statsBar = document.querySelector('.stats-bar');
        if (statsBar) {
            const btn = document.createElement('button');
            btn.className = 'mobile-menu-btn';
            btn.setAttribute('aria-label', 'Ouvrir le menu');
            btn.innerHTML = '<i class="bi bi-list"></i>';
            btn.addEventListener('click', toggleMenu);

            // On insère le bouton tout à gauche de la stats-bar
            statsBar.insertBefore(btn, statsBar.firstChild);

            // Petit correctif flexbox pour aligner le texte de la stats bar s'il y a le bouton
            const textSpan = statsBar.querySelector('.stats-text');
            if (textSpan) {
                textSpan.style.display = 'flex';
                textSpan.style.alignItems = 'center';
                textSpan.style.gap = '10px';
            }
        }
    }

    /**
     * ⚡ Télécharge la liste dynamique des plateformes actives sur le backend
     */
    async _loadPlatformManifest() {
        try {
            // Les panneaux personnalisés OBS authentifiés ont besoin du manifeste et des CSS plateformes (Twitch/YouTube)
            const response = await fetch('/api/platforms/manifest');
            if (response.ok && !response.redirected) {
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
        if (!placeholder || this.isObsMode()) return;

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

                // ⚡ EXTRACTION : On retire le bouton de déconnexion pour le traiter à part
                const logoutItem = allowedItems.find(i => i.id === 'logout');
                const menuItems = allowedItems.filter(i => i.id !== 'logout');

                // 2. Extraction dynamique et pondération des catégories
                const categoryMap = new Map();

                // La catégorie racine (Home) est prioritaire absolue (Poids 0)
                categoryMap.set('root', 0);

                menuItems.forEach(item => {
                    if (item.category && item.category !== 'root') {
                        // On cherche un "categoryOrder". S'il n'existe pas, on met 50 par défaut.
                        const weight = item.categoryOrder !== undefined ? item.categoryOrder : 50;

                        if (!categoryMap.has(item.category)) {
                            categoryMap.set(item.category, weight);
                        } else {
                            // Si plusieurs items partagent la même catégorie, on conserve le poids le plus fort (le plus petit chiffre)
                            categoryMap.set(item.category, Math.min(categoryMap.get(item.category), weight));
                        }
                    }
                });

                // Tri des catégories : Poids (croissant) puis Ordre Alphabétique FR
                const categories = Array.from(categoryMap.keys()).sort((catA, catB) => {
                    const weightA = categoryMap.get(catA);
                    const weightB = categoryMap.get(catB);

                    if (weightA !== weightB) {
                        return weightA - weightB;
                    }

                    // En cas d'égalité de poids (ex: 50 et 50), on trie par ordre alphabétique localisé
                    return catA.localeCompare(catB, 'fr-FR', { sensitivity: 'base' });
                });

                // 3. Rendu des tiroirs et liens standards
                categories.forEach(cat => {
                    const items = menuItems.filter(i => i.category === cat).sort((a, b) => a.order - b.order);

                    if (items.length > 0) {
                        let targetContainer = navContainer;

                        // Création du tiroir pour les catégories nommées (on ignore la 'root' qui reste fixe)
                        if (cat !== 'root') {
                            const catHeader = document.createElement('div');
                            catHeader.className = 'nav-category-header';

                            const catKey = `nav.cat_${cat.toLowerCase().replace(/ /g, '_').replace(/é/g, 'e')}`;
                            const translatedCat = this.i18n.t(catKey) !== `[${catKey}]` ? this.i18n.t(catKey) : cat;

                            catHeader.innerHTML = `<span>${translatedCat}</span> <i class="bi bi-chevron-down chevron-icon"></i>`;

                            const catContent = document.createElement('div');
                            catContent.className = 'nav-category-content';

                            const hasActiveLink = items.some(item => {
                                const itemPath = item.path.split('#')[0];
                                const itemHash = item.path.split('#')[1] ? '#' + item.path.split('#')[1] : '';
                                return itemPath === currentPath && (!itemHash || itemHash === currentHash);
                            });

                            if (hasActiveLink) {
                                catHeader.classList.add('open');
                                catContent.classList.add('open');
                            }

                            catHeader.addEventListener('click', () => {
                                catHeader.classList.toggle('open');
                                catContent.classList.toggle('open');
                            });

                            navContainer.appendChild(catHeader);
                            navContainer.appendChild(catContent);
                            targetContainer = catContent;
                        }

                        // Injection des liens
                        items.forEach(item => {
                            const a = document.createElement('a');
                            a.href = item.path;
                            a.className = 'nav-link';
                            a.setAttribute('data-path', item.path);

                            const linkKey = `nav.link_${item.id.toLowerCase().replace('-', '_')}`;
                            const displayName = this.i18n.t(linkKey) !== `[${linkKey}]` ? this.i18n.t(linkKey) : item.name;

                            a.innerHTML = `${item.icon} ${displayName}`;

                            // Surbrillance active
                            const itemPath = item.path.split('#')[0];
                            const itemHash = item.path.split('#')[1] ? '#' + item.path.split('#')[1] : '';

                            if (itemPath === currentPath) {
                                if (!itemHash || itemHash === currentHash) {
                                    a.style.borderColor = 'var(--almeris-bright)';
                                    a.style.color = '#fff';
                                }
                            }

                            targetContainer.appendChild(a);
                        });
                    }
                });

                // 4. ⚡ NOUVEAU : Injection des actions fixes en bas (Déconnexion + Langue)
                const bottomContainer = document.createElement('div');
                bottomContainer.className = 'sidebar-bottom-actions';

                if (logoutItem) {
                    const a = document.createElement('a');
                    a.href = '#';
                    a.className = 'nav-link';
                    a.id = 'logout-btn';

                    const linkKey = `nav.link_logout`;
                    const displayName = this.i18n.t(linkKey) !== `[${linkKey}]` ? this.i18n.t(linkKey) : logoutItem.name;
                    a.innerHTML = `${logoutItem.icon} ${displayName}`;

                    this.logoutBtn = a;
                    a.addEventListener('click', (e) => {
                        e.preventDefault();
                        this.handleLogout();
                    });
                    bottomContainer.appendChild(a);
                }

                const langContainer = document.createElement('div');
                langContainer.className = 'lang-selector-container';
                langContainer.innerHTML = `
                    <select class="lang-select" id="global-lang-select" aria-label="Changer de langue">
                        <option value="fr" ${this.i18n.locale === 'fr' ? 'selected' : ''}>🇫🇷 Français</option>
                        <option value="en" ${this.i18n.locale === 'en' ? 'selected' : ''}>🇺🇸 English</option>
                    </select>
                `;

                bottomContainer.appendChild(langContainer);
                navContainer.appendChild(bottomContainer);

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
                if (response.redirected && response.url.includes('/login')) {
                    window.location.href = `/login?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`;
                    return;
                }
                if (!response.ok) throw new Error("Le serveur web ne répond pas.");

                const data = await response.json();
                this._lastKnownOnAir = Boolean(data.isOnAir);
                this.updateOnAirUI(this._lastKnownOnAir);

                // ⚡ DÉTECTION DE L'ERREUR : Si l'utilisateur voulait allumer le flux mais qu'il est resté éteint
                if (!wasOnAir && !data.isOnAir) {
                    const errMsg = this.i18n.t('global.toast_auth_error') !== '[global.toast_auth_error]'
                        ? this.i18n.t('global.toast_auth_error')
                        : "Impossible d'initier le direct. Vérifiez vos autorisations API.";
                    this.showToast(errMsg, true);
                }

            } catch (err) {
                console.error("[AppCore] Erreur lors du toggle On Air :", err.message);
                this.showToast(err.message, true);
            } finally {
                this.onAirBtn.disabled = false;
            }
        });
    }

    /**
     * Met à jour graphiquement le bouton On Air avec prise en charge i18n
     */
    updateOnAirUI(isOnAir) {
        if (!this.onAirBtn) return;
        if (isOnAir) {
            this.onAirBtn.classList.add('active');
            if (this.onAirLabel) this.onAirLabel.textContent = this.i18n.t('global.status_online');
        } else {
            this.onAirBtn.classList.remove('active');
            if (this.onAirLabel) this.onAirLabel.textContent = this.i18n.t('global.status_standby');
        }
    }

    /**
     * Aide au formatage d'un élément HTML pour lui ajouter ses icônes de plateforme
     */
    applyPlatformStyle(element, platformName) {
        if (!platformName || !element) return;
        const normalized = String(platformName).toLowerCase();
        const config = this.platforms[normalized];
        if (!config) return;

        const badge = element.querySelector('.platform-badge');
        const icon = element.querySelector('.platform-icon');

        if (badge) badge.classList.add(normalized);
        if (icon) {
            icon.classList.add(normalized, config.icon);
        }
    }
}

// Export d'une instance unique globale (Singleton client)
window.appCore = new AppCore();
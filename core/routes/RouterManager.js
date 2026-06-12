const express = require('express');
const path = require('path');

class RouterManager {
    constructor(context) {
        this.context = context;
        this.router = express.Router();
        this._setupCoreRoutes();
        
        // Injection des routes des plugins
        this.context.pluginManager.registerRoutes(this.router, this._isAuthenticated);
    }

    _isAuthenticated = (req, res, next) => {
        if (req.session && req.session.userId) return next();
        res.redirect('/login');
    }

    getRouter() { return this.router; }

    _setupCoreRoutes() {
        // Fournit le manifeste UI global (Core + Plugins) au Front-end
        this.router.get('/api/app/manifest', this._isAuthenticated, (req, res) => {
            const uiManifest = [
                { id: 'home', name: 'Accueil', icon: '🏠', path: '/', hideCard: true } // Ne génère pas de carte sur l'accueil
            ];

            // On boucle sur tous les plugins allumés pour récupérer leurs interfaces
            this.context.pluginManager.plugins.forEach(p => {
                if (typeof p.getManifest === 'function') {
                    const manifest = p.getManifest();
                    if (manifest) uiManifest.push(manifest);
                }
            });

            // On ajoute le module natif des plateformes à la fin
            uiManifest.push({
                id: 'platforms', name: 'Intégrations API', icon: '🔑', path: '/platforms',
                description: 'Associez ou déconnectez vos comptes de streaming Twitch et YouTube et activez la conformité RGPD de collecte.',
                actionText: 'Gérer les clés'
            });

            res.json(uiManifest);
        });

        // ⚡ Interception du favicon pour éviter l'erreur 404 polluante en console
        this.router.get('/favicon.ico', (req, res) => res.status(204).end());

        // Fichiers statiques
        this.router.use('/css', express.static(path.join(__dirname, '../../public/css')));
        this.router.use('/js', express.static(path.join(__dirname, '../../public/js')));
        this.router.use('/components', express.static(path.join(__dirname, '../../public/components')));

        // Montage dynamique des dossiers publics des plateformes
        const fs = require('fs');
        const platformsDir = path.join(__dirname, '../../platforms');
        if (fs.existsSync(platformsDir)) {
            fs.readdirSync(platformsDir).forEach(folder => {
                const publicPath = path.join(platformsDir, folder, 'public');
                if (fs.existsSync(publicPath)) {
                    this.router.use(`/assets/${folder}`, express.static(publicPath));
                }
            });
        }

        // Pages HTML "Core"
        this.router.get('/login', (req, res) => res.sendFile(path.join(__dirname, '../../public/login.html')));
        this.router.get('/', this._isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../../public/index.html')));
        this.router.get('/platforms', this._isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../../public/platforms.html')));
        this.router.get('/profile', this._isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../../public/profile.html')));

        // Injection des modules de domaine isolés
        require('../auth/authRoutes')(this.router, this.context, this._isAuthenticated);
        require('./profileRoutes')(this.router, this.context, this._isAuthenticated);
        require('../platforms/platformRoutes')(this.router, this.context, this._isAuthenticated);
        require('./superAdminRoutes')(this.router, this.context, this._isAuthenticated);
        require('./adminRoutes')(this.router, this.context, this._isAuthenticated);
    }
}
module.exports = RouterManager;
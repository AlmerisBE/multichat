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

        // Injection des modules de domaine isolés
        require('../auth/authRoutes')(this.router, this.context, this._isAuthenticated);
        require('../platforms/platformRoutes')(this.router, this.context, this._isAuthenticated);
    }
}
module.exports = RouterManager;
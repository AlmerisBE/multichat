const express = require('express');
const path = require('path');
const fs = require('fs');
const requirePermission = require('../auth/rbac');

// ⚡ Importation des nouvelles classes utilitaires
const ManifestBuilder = require('./classes/ManifestBuilder');
const LocaleBuilder = require('./classes/LocaleBuilder');

class RouterManager {
    constructor(context) {
        this.context = context;
        this.router = express.Router();

        // Initialisation des constructeurs d'agrégation
        this.manifestBuilder = new ManifestBuilder(this.context);
        this.localeBuilder = new LocaleBuilder(path.join(__dirname, '../../'));

        this._setupCoreRoutes();

        // Injection des routes des modules et plugins
        this.context.moduleManager.registerRoutes(this.router, this._isAuthenticated, requirePermission);
        this.context.pluginManager.registerRoutes(this.router, this._isAuthenticated, requirePermission);
    }

    _isAuthenticated = (req, res, next) => {
        if (req.session && req.session.userId) return next();
        res.redirect('/login');
    }

    // Redirige vers le nouveau HUB (/home) si une session existe
    _redirectIfAuthenticated = (req, res, next) => {
        if (req.session && req.session.userId) return res.redirect('/home');
        next();
    }

    getRouter() { return this.router; }

    _setupCoreRoutes() {
        // On génère un timestamp unique à chaque démarrage du serveur
        const APP_VERSION = Date.now();

        // ⚡ Utilisation de la nouvelle classe ManifestBuilder
        this.router.get('/api/app/manifest', this._isAuthenticated, (req, res) => {
            const uiManifest = this.manifestBuilder.build();
            res.json(uiManifest);
        });

        this.router.get('/favicon.ico', (req, res) => res.status(204).end());

        // Fichiers statiques
        this.router.use('/css', express.static(path.join(__dirname, '../../public/css')));
        this.router.use('/js', express.static(path.join(__dirname, '../../public/js')));
        this.router.use('/components', express.static(path.join(__dirname, '../../public/components')));
        this.router.use('/fonts', express.static(path.join(__dirname, '../../public/fonts')));

        // ⚡ Utilisation de la nouvelle classe LocaleBuilder
        this.router.get('/api/locales/:lang', (req, res) => {
            const mergedLocales = this.localeBuilder.build(req.params.lang);

            // Si l'objet est vide, la langue n'existe nulle part (déclenche le Fallback)
            if (Object.keys(mergedLocales).length === 0) {
                return res.status(404).json({ error: "Langue introuvable" });
            }

            res.json(mergedLocales);
        });

        // Montage dynamique des dossiers publics des plateformes
        const platformsDir = path.join(__dirname, '../../platforms');
        if (fs.existsSync(platformsDir)) {
            fs.readdirSync(platformsDir).forEach(folder => {
                const publicPath = path.join(platformsDir, folder, 'public');
                if (fs.existsSync(publicPath)) {
                    this.router.use(`/assets/${folder}`, express.static(publicPath));
                }
            });
        }

        // Middleware global d'injection de la variable de version
        // Permettra aux pages HTML de forcer le rafraîchissement des JS/CSS
        this.router.use((req, res, next) => {
            res.locals.appVersion = APP_VERSION;
            next();
        });

        // On va transformer les res.sendFile() en res.send() 
        // pour remplacer à la volée la chaîne "?v=APP_VERSION" par le timestamp réel.
        const renderHtml = (filePath) => {
            return (req, res) => {
                try {
                    let content = fs.readFileSync(filePath, 'utf8');
                    // Remplacement dynamique du tag de version
                    content = content.replace(/\?v=APP_VERSION/g, `?v=${res.locals.appVersion}`);
                    res.send(content);
                } catch (e) {
                    res.status(500).send("Erreur lors de la lecture du fichier HTML.");
                }
            };
        };

        // Pages HTML "Core" avec injection de version
        // APPLICATION DU MIDDLEWARE : _redirectIfAuthenticated sur /login
        this.router.get('/login', this._redirectIfAuthenticated, renderHtml(path.join(__dirname, '../../public/login.html')));

        // Injection des modules de domaine isolés
        require('../auth/authRoutes')(this.router, this.context, this._isAuthenticated);
    }
}
module.exports = RouterManager;
const express = require('express');
const path = require('path');
const fs = require('fs');
const requirePermission = require('../auth/rbac');
const HtmlRenderer = require('../utils/HtmlRenderer');

// ⚡ Importation des nouvelles classes utilitaires
const ManifestBuilder = require('./classes/ManifestBuilder');
const LocaleBuilder = require('./classes/LocaleBuilder');
const HealthChecker = require('./classes/HealthChecker');

class RouterManager {
    constructor(context) {
        this.context = context;
        this.router = express.Router();

        // Initialisation des constructeurs d'agrégation et de supervision
        this.manifestBuilder = new ManifestBuilder(this.context);
        this.localeBuilder = new LocaleBuilder(path.join(__dirname, '../../'));
        this.healthChecker = new HealthChecker(this.context);

        this._setupCoreRoutes();

        // Injection des routes des modules et plugins
        this.context.moduleManager.registerRoutes(this.router, this._isAuthenticated, requirePermission);
        this.context.pluginManager.registerRoutes(this.router, this._isAuthenticated, requirePermission);
    }

    _sanitizeRedirectPath(target) {
        if (typeof target !== 'string') return null;
        const trimmed = target.trim();
        if (
            !trimmed.startsWith('/') ||
            trimmed.startsWith('//') ||
            trimmed.includes('\\') ||
            trimmed.startsWith('/login') ||
            trimmed.startsWith('/api/')
        ) {
            return null;
        }
        return trimmed;
    }

    _isAuthenticated = (req, res, next) => {
        if (req.session && req.session.userId) return next();
        const target = req.originalUrl || req.url || '';
        if (req.method === 'GET' && this._sanitizeRedirectPath(target) && target !== '/' && target !== '/home') {
            return res.redirect(`/login?redirect=${encodeURIComponent(target)}`);
        }
        res.redirect('/login');
    }

    // Redirige vers la page demandée (ex: dock OBS) ou vers le HUB (/home) si une session existe
    _redirectIfAuthenticated = (req, res, next) => {
        if (req.session && req.session.userId) {
            const safeRedirect = this._sanitizeRedirectPath(req.query?.redirect);
            return res.redirect(safeRedirect || '/home');
        }
        next();
    }

    getRouter() { return this.router; }

    _setupCoreRoutes() {
        // On génère un timestamp unique à chaque démarrage du serveur
        const APP_VERSION = Date.now();

        // ⚡ Endpoint de santé pour Docker HEALTHCHECK et CI/CD Smoke-Test
        this.router.get('/api/health', async (req, res) => {
            const { httpStatus, body } = await this.healthChecker.check();
            res.status(httpStatus).json(body);
        });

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
            if (!/^[a-z]{2}(-[A-Z]{2})?$/.test(req.params.lang)) {
                return res.status(400).json({ error: "Code langue invalide" });
            }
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

        // Pages HTML "Core" avec injection de version
        // APPLICATION DU MIDDLEWARE : _redirectIfAuthenticated sur /login
        this.router.get('/login', this._redirectIfAuthenticated, HtmlRenderer.generate(path.join(__dirname, '../../public/login.html')));

        // Injection des modules de domaine isolés
        require('../auth/authRoutes')(this.router, this.context, this._isAuthenticated);
    }
}
module.exports = RouterManager;
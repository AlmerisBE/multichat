const express = require('express');
const path = require('path');
const fs = require('fs'); // ⚡ Import remonté ici
const requirePermission = require('../auth/rbac');

class RouterManager {
    constructor(context) {
        this.context = context;
        this.router = express.Router();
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

        // Fournit le manifeste UI global (Core + Plugins) au Front-end
        this.router.get('/api/app/manifest', this._isAuthenticated, (req, res) => {
            // Seules les routes statiques incontournables restent ici
            const uiManifest = [
                { id: 'logout', name: 'Déconnexion', icon: '🚪', path: '#', hideCard: true, category: 'Mon compte', order: 3 }
            ];

            // FUSION MAGIQUE : On récupère les manifestes des Modules ET des Plugins
            const allExtensions = [
                ...this.context.moduleManager.modules,
                ...this.context.pluginManager.plugins
            ];

            allExtensions.forEach(ext => {
                if (typeof ext.getManifest === 'function') {
                    const manifest = ext.getManifest();
                    if (manifest) {
                        if (Array.isArray(manifest)) uiManifest.push(...manifest);
                        else uiManifest.push(manifest);
                    }
                }
            });

            res.json(uiManifest);
        });

        this.router.get('/favicon.ico', (req, res) => res.status(204).end());

        // Fichiers statiques
        this.router.use('/css', express.static(path.join(__dirname, '../../public/css')));
        this.router.use('/js', express.static(path.join(__dirname, '../../public/js')));
        this.router.use('/components', express.static(path.join(__dirname, '../../public/components')));
        this.router.use('/fonts', express.static(path.join(__dirname, '../../public/fonts')));

        // API : Agrégateur dynamique d'Internationalisation (Core + Plugins + Plateformes)
        this.router.get('/api/locales/:lang', (req, res) => {
            const lang = req.params.lang;
            let mergedLocales = {};

            // Fonction utilitaire pour fusionner les dictionnaires
            const deepMerge = (target, source) => {
                for (const key in source) {
                    if (source[key] instanceof Object && !Array.isArray(source[key])) {
                        if (!target[key]) Object.assign(target, { [key]: {} });
                        deepMerge(target[key], source[key]);
                    } else {
                        Object.assign(target, { [key]: source[key] });
                    }
                }
                return target;
            };

            const mergeLocales = (filePath) => {
                if (fs.existsSync(filePath)) {
                    try {
                        const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
                        mergedLocales = deepMerge(mergedLocales, data);
                    } catch (e) {
                        console.error(`[i18n] Erreur de parsing sur ${filePath}:`, e.message);
                    }
                }
            };

            // 1. Dictionnaire Core (Global, Nav, Home, Admin, etc.)
            mergeLocales(path.join(__dirname, `../../public/locales/${lang}.json`));

            // 2. Dictionnaires des Plugins
            const pluginsDir = path.join(__dirname, '../../plugins');
            if (fs.existsSync(pluginsDir)) {
                fs.readdirSync(pluginsDir).forEach(folder => {
                    mergeLocales(path.join(pluginsDir, folder, 'locales', `${lang}.json`));
                });
            }

            // 3. Dictionnaires des Plateformes
            const platformsDir = path.join(__dirname, '../../platforms');
            if (fs.existsSync(platformsDir)) {
                fs.readdirSync(platformsDir).forEach(folder => {
                    mergeLocales(path.join(platformsDir, folder, 'locales', `${lang}.json`));
                });
            }

            // 4. Dictionnaires des Modules (⚡ CORRIGÉ ICI)
            const modulesDir = path.join(__dirname, '../../modules');
            if (fs.existsSync(modulesDir)) {
                fs.readdirSync(modulesDir).forEach(folder => {
                    mergeLocales(path.join(modulesDir, folder, 'locales', `${lang}.json`));
                });
            }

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
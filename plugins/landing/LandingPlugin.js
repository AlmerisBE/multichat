const BasePlugin = require('../../core/plugins/BasePlugin');
const fs = require('fs');
const path = require('path');

class LandingPlugin extends BasePlugin {
    constructor(context) {
        super(context);
    }

    registerRoutes(router, isAuthenticated, requirePermission) {
        // Middleware local : Redirige vers le HUB si l'utilisateur est déjà connecté
        const redirectIfAuth = (req, res, next) => {
            if (req.session && req.session.userId) return res.redirect('/home');
            next();
        };

        // ⚡ Prise de contrôle de la route racine
        router.get('/', redirectIfAuth, (req, res) => {
            try {
                let content = fs.readFileSync(path.join(__dirname, 'public/landing.html'), 'utf8');
                // Injection dynamique du cache-buster global
                content = content.replace(/\?v=APP_VERSION/g, `?v=${res.locals.appVersion || Date.now()}`);
                res.send(content);
            } catch (e) {
                res.status(500).send("Erreur de chargement de la vitrine.");
            }
        });
    }

    // On ne déclare pas de getManifest() car la vitrine ne doit pas apparaître dans le menu latéral.
}

module.exports = LandingPlugin;
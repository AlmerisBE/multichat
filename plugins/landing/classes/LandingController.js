const fs = require('fs');
const path = require('path');

class LandingController {
    constructor(context) {
        this.context = context;
    }

    // Middleware local extrait du routeur
    redirectIfAuth(req, res, next) {
        if (req.session && req.session.userId) return res.redirect('/home');
        next();
    }

    renderLandingPage(req, res) {
        try {
            let content = fs.readFileSync(path.join(__dirname, 'public/landing.html'), 'utf8');
            content = content.replace(/\?v=APP_VERSION/g, `?v=${res.locals.appVersion || Date.now()}`);
            res.send(content);
        } catch (e) {
            res.status(500).send("Erreur de chargement de la vitrine.");
        }
    }
}

module.exports = LandingController;
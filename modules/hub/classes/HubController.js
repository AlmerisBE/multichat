const path = require('path');
const fs = require('fs');

class HubController {
    constructor(context) {
        this.context = context;
    }

    renderHomePage(req, res) {
        try {
            let content = fs.readFileSync(path.join(__dirname, '../public/hub.html'), 'utf8');
            content = content.replace(/\?v=APP_VERSION/g, `?v=${res.locals.appVersion || Date.now()}`);
            res.send(content);
        } catch (e) {
            res.status(500).send("Erreur de chargement du Hub.");
        }
    }
}

module.exports = HubController;
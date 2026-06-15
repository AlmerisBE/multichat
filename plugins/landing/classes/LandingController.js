const path = require('path');
const HtmlRenderer = require('../../../core/utils/HtmlRenderer');

class LandingController {
    constructor(context) {
        this.context = context;
    }

    redirectIfAuth(req, res, next) {
        if (req.session && req.session.userId) return res.redirect('/home');
        next();
    }

    renderLandingPage(req, res) {
        HtmlRenderer.serve(res, path.join(__dirname, '../public/landing.html'));
    }
}

module.exports = LandingController;
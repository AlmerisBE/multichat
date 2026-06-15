const path = require('path');
const HtmlRenderer = require('../../../core/utils/HtmlRenderer');

class HubController {
    constructor(context) {
        this.context = context;
    }

    renderHomePage(req, res) {
        HtmlRenderer.serve(res, path.join(__dirname, '../public/hub.html'));
    }
}

module.exports = HubController;
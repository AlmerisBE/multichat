const path = require('path');
const HtmlRenderer = require('../../../core/utils/HtmlRenderer');

class DashboardController {
    constructor(context) {
        this.context = context;
    }

    renderDashboardPage(req, res) {
        HtmlRenderer.serve(res, path.join(__dirname, '../public/dashboard.html'));
    }
}

module.exports = DashboardController;
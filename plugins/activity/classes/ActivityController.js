const path = require('path');
const HtmlRenderer = require('../../../core/utils/HtmlRenderer');

class ActivityController {
    constructor(context) {
        this.context = context;
    }

    renderActivityPage(req, res) {
        HtmlRenderer.serve(res, path.join(__dirname, '../public/activity.html'));
    }
}

module.exports = ActivityController;
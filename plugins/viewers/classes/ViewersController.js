const path = require('path');
const HtmlRenderer = require('../../../core/utils/HtmlRenderer');

class ViewersController {
    constructor(context) {
        this.context = context;
    }

    renderViewersPage(req, res) {
        HtmlRenderer.serve(res, path.join(__dirname, '../public/viewers.html'));
    }
}

module.exports = ViewersController;
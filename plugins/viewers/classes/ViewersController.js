const path = require('path');

class ViewersController {
    constructor(context) {
        this.context = context;
    }

    renderViewersPage(req, res) {
        res.sendFile(path.join(__dirname, '../public/viewers.html'));
    }
}

module.exports = ViewersController;
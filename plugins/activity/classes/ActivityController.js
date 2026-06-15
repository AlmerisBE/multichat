const path = require('path');

class ActivityController {
    constructor(context) {
        this.context = context;
    }

    renderActivityPage(req, res) {
        res.sendFile(path.join(__dirname, '../public/activity.html'));
    }
}

module.exports = ActivityController;
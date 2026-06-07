const BasePlugin = require('../core/BasePlugin');
const path = require('path');

class ChatPlugin extends BasePlugin {
    registerRoutes(router, isAuthenticated) {
        router.get('/chat', isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/chat.html')));
    }

    getDispatchers() {
        return {
            message: (userId, msg) => this.context.sockets.broadcastMessage(userId, msg)
        };
    }
}
module.exports = ChatPlugin;
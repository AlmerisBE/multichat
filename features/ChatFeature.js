const FeatureModule = require('../core/FeatureModule');
const path = require('path');

class ChatFeature extends FeatureModule {
    registerRoutes(router, isAuthenticated) {
        router.get('/chat', isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/chat.html')));
    }

    getDispatchers() {
        return {
            message: (userId, msg) => this.context.sockets.broadcastMessage(userId, msg)
        };
    }
}
module.exports = ChatFeature;
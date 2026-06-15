class ChatDispatcher {
    constructor(context) {
        this.context = context;
    }

    /**
     * Propage un message reçu d'une plateforme vers les WebSockets du front-end
     */
    handleMessage(userId, msg) {
        this.context.sockets.broadcastMessage(userId, msg);
    }
}

module.exports = ChatDispatcher;
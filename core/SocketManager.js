const { Server } = require('socket.io');

class SocketManager {
    constructor(httpServer) {
        this.io = new Server(httpServer);
    }

    init(currentOnAirState, getRecentActivity, onToggleRequested) {
        this.io.on('connection', async (socket) => {
            // Synchro d'état On Air au boot du client
            socket.emit('onair-status-update', { isOnAir: currentOnAirState() });

            // Envoi de l'historique
            try {
                const history = await getRecentActivity();
                socket.emit('activity-history', history);
            } catch (e) {
                console.error("[SocketManager] Erreur historique client :", e.message);
            }

            // Écoute du Toggle manuel de crise depuis l'UI
            socket.on('toggle-onair-force', () => {
                onToggleRequested();
            });
        });
    }

    // Contrat d'émission unifié vers le web
    broadcastMessage(msg) { this.io.emit('chat-message', msg); }
    broadcastEvent(event) { this.io.emit('new-stream-event', event); }
    broadcastMemberList(update) { this.io.emit('member-list-update', update); }
    broadcastOnAirState(isOnAir) { this.io.emit('onair-status-update', { isOnAir }); }
}

module.exports = SocketManager;
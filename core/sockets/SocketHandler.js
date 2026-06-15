const { Server } = require('socket.io');
const Logger = require('../utils/Logger');

class SocketHandler {
    constructor(httpServer) {
        this.io = new Server(httpServer);
    }

    /**
     * Initialise Socket.io et câble le filtrage par session utilisateur
     */
    init(sessionMiddleware, currentOnAirState, getRecentActivity, onToggleRequested, onUserActive, onUserInactive) {
        
        this.io.use((socket, next) => {
            sessionMiddleware(socket.request, {}, next);
        });

        this.io.on('connection', async (socket) => {
            const session = socket.request.session;

            if (!session || !session.userId) {
                socket.disconnect(true);
                return;
            }

            const userId = session.userId;
            const userRoom = `user_room_${userId}`;

            socket.join(userRoom);
            
            // 🧠 COMPTAGE : Si c'est le premier onglet que l'utilisateur ouvre
            const roomSockets = await this.io.in(userRoom).fetchSockets();
            if (roomSockets.length === 1) {
                onUserActive(userId);
            }

            Logger.info(`[SocketManager] 👥 Connexion. (${roomSockets.length} onglet(s) pour l'utilisateur ${userId})`);

            socket.emit('onair-status-update', { isOnAir: currentOnAirState(userId) });

            try {
                const history = await getRecentActivity(userId);
                socket.emit('activity-history', history);
            } catch (e) {
                Logger.error(`[SocketManager] Échec historique (User: ${userId}) :`, e.message);
            }

            socket.on('toggle-onair-force', () => {
                onToggleRequested(userId);
            });

            socket.on('disconnect', async () => {
                // 🧠 COMPTAGE : On vérifie s'il reste des onglets ouverts après cette déconnexion
                const remainingSockets = await this.io.in(userRoom).fetchSockets();
                Logger.info(`[SocketManager] 📴 Déconnexion. (Reste ${remainingSockets.length} onglet(s) pour l'utilisateur ${userId})`);
                
                if (remainingSockets.length === 0) {
                    onUserInactive(userId); // Signale au serveur que l'utilisateur est totalement parti
                }
            });
        });
    }

    // ==========================================================================
    // 🛰️ DISPATCHERS CIBLÉS (Émissions cloisonnées par utilisateur)
    // ==========================================================================

    /**
     * Propager un message de chat uniquement à son destinataire légitime
     */
    broadcastMessage(userId, msg) { 
        this.io.to(`user_room_${userId}`).emit('chat-message', msg); 
    }

    /**
     * Émettre une alerte (Sub, Dons) uniquement dans la console du streamer concerné
     */
    broadcastEvent(userId, event) { 
        this.io.to(`user_room_${userId}`).emit('new-stream-event', event); 
    }

    /**
     * Rafraîchir la liste des spectateurs d'une seule session
     */
    broadcastMemberList(userId, update) { 
        this.io.to(`user_room_${userId}`).emit('member-list-update', update); 
    }

    /**
     * Notifier du changement d'état du bouton On Air
     */
    broadcastOnAirState(userId, isOnAir) { 
        this.io.to(`user_room_${userId}`).emit('onair-status-update', { isOnAir }); 
    }
}

module.exports = SocketHandler;
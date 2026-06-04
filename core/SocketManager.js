const { Server } = require('socket.io');

class SocketManager {
    constructor(httpServer) {
        this.io = new Server(httpServer);
    }

    /**
     * Initialise Socket.io et câble le filtrage par session utilisateur
     */
    init(sessionMiddleware, currentOnAirState, getRecentActivity, onToggleRequested) {
        
        // 🔒 BRIDGE DE SÉCURITÉ : On force Socket.io à exécuter le middleware de session d'Express
        this.io.use((socket, next) => {
            sessionMiddleware(socket.request, {}, next);
        });

        this.io.on('connection', async (socket) => {
            const session = socket.request.session;

            // 🛡️ REJET COMPLIANCE : Pas de session active = déconnexion immédiate
            if (!session || !session.userId) {
                console.warn("[SocketManager] 🚨 Tentative de connexion WebSocket anonyme rejetée.");
                socket.disconnect(true);
                return;
            }

            const userId = session.userId;
            const userRoom = `user_room_${userId}`;

            // 🚪 ISOLATION : Le socket rejoint la chambre privée exclusive de l'utilisateur
            socket.join(userRoom);
            console.log(`[SocketManager] 👥 Streamer connecté : ${session.username} (Room: ${userRoom})`);

            // Synchronisation de l'état On Air au boot de ce client spécifique
            socket.emit('onair-status-update', { isOnAir: currentOnAirState() });

            // Envoi ciblé de l'historique de l'utilisateur (Filtré par son userId en BDD)
            try {
                const history = await getRecentActivity(userId);
                socket.emit('activity-history', history);
            } catch (e) {
                console.error(`[SocketManager] Échec historique pour l'utilisateur ${userId} :`, e.message);
            }

            // Écoute du bouton d'override manuel depuis l'UI
            socket.on('toggle-onair-force', () => {
                onToggleRequested();
            });

            socket.on('disconnect', () => {
                console.log(`[SocketManager] 📴 Déconnexion de la room ${userRoom} (${session.username})`);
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

module.exports = SocketManager;
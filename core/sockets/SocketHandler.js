const { Server } = require('socket.io');
const Logger = require('../utils/Logger');
const db = require('../database/DatabaseManager'); // ⚡ Importation de la BDD

class SocketHandler {
    constructor(httpServer) {
        this.io = new Server(httpServer, {
            cors: { origin: "*", methods: ["GET", "POST"] } // ⚡ Sécurité assouplie pour les navigateurs embarqués (OBS)
        });
    }

    init(sessionMiddleware, currentOnAirState, getRecentActivity, onToggleRequested, onUserActive, onUserInactive) {
        this.io.use((socket, next) => {
            sessionMiddleware(socket.request, {}, next);
        });

        this.io.on('connection', async (socket) => {
            let userId = socket.request.session?.userId;
            const widgetKey = socket.handshake.query.widgetKey; // ⚡ Récupération de la clé passée dans l'URL
            let isWidget = false;

            // ⚡ AUTHENTIFICATION WIDGET OBS (Sans cookie de session)
            if (!userId && widgetKey) {
                const user = await db.get(`SELECT id FROM users WHERE widget_key = ?`, [widgetKey]);
                if (user) {
                    userId = user.id;
                    isWidget = true;
                }
            }

            if (!userId) {
                socket.disconnect(true);
                return;
            }

            const userRoom = `user_room_${userId}`;
            socket.join(userRoom);

            // 🧠 SÉPARATION DES LOGIQUES : Les widgets OBS n'ont besoin que d'écouter, pas de déclencher la machine
            if (isWidget) {
                Logger.info(`[SocketManager] 🖥️ Widget OBS connecté (User ${userId})`);
                socket.on('disconnect', () => Logger.info(`[SocketManager] 🖥️ Widget OBS déconnecté (User ${userId})`));
                return; // ⚡ Fin de l'exécution pour le widget
            }

            // --- LOGIQUE EXISTANTE POUR L'INTERFACE WEB (Console) ---

            const webSockets = await this._getWebSocketsInRoom(userRoom);
            if (webSockets.length === 1) onUserActive(userId);

            Logger.info(`[SocketManager] 👥 Connexion Web. (${webSockets.length} onglet(s) pour User ${userId})`);

            socket.emit('onair-status-update', { isOnAir: currentOnAirState(userId) });

            try {
                const history = await getRecentActivity(userId);
                socket.emit('activity-history', history);
            } catch (e) {
                Logger.error(`[SocketManager] Échec historique (User: ${userId}) :`, e.message);
            }

            socket.on('toggle-onair-force', () => onToggleRequested(userId));

            socket.on('disconnect', async () => {
                const remainingWebSockets = await this._getWebSocketsInRoom(userRoom);
                Logger.info(`[SocketManager] 📴 Déconnexion Web. (Reste ${remainingWebSockets.length} onglet(s) pour User ${userId})`);

                if (remainingWebSockets.length === 0) onUserInactive(userId);
            });
        });
    }

    /**
     * Filtre utilitaire pour compter uniquement les vrais navigateurs web (et ignorer les widgets)
     * @private
     */
    async _getWebSocketsInRoom(roomName) {
        const allSockets = await this.io.in(roomName).fetchSockets();
        return allSockets.filter(s => !s.handshake.query.widgetKey);
    }

    broadcastMessage(userId, msg) { this.io.to(`user_room_${userId}`).emit('chat-message', msg); }
    broadcastEvent(userId, event) { this.io.to(`user_room_${userId}`).emit('new-stream-event', event); }
    broadcastMemberList(userId, update) { this.io.to(`user_room_${userId}`).emit('member-list-update', update); }
    broadcastOnAirState(userId, isOnAir) { this.io.to(`user_room_${userId}`).emit('onair-status-update', { isOnAir }); }
}

module.exports = SocketHandler;
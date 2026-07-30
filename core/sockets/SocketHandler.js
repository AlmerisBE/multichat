const { Server } = require('socket.io');
const { createAdapter } = require('@socket.io/redis-adapter');
const { createClient } = require('redis');
const Logger = require('../utils/Logger');

class SocketHandler {
    constructor(httpServer) {
        this.io = new Server(httpServer, {
            cors: { origin: "*", methods: ["GET", "POST"] }
        });

        // ⚡ Instanciation des clients Redis Pub/Sub pour l'adaptateur
        const redisUrl = process.env.REDIS_URL || 'redis://redis:6379';
        this.pubClient = createClient({ url: redisUrl });
        this.subClient = this.pubClient.duplicate();

        // ⚡ Monitoring des erreurs Redis
        this.pubClient.on('error', (err) => Logger.error('[REDIS-SOCKET] Erreur PubClient :', err.message));
        this.subClient.on('error', (err) => Logger.error('[REDIS-SOCKET] Erreur SubClient :', err.message));

        // ⚡ Câblage asynchrone de l'adaptateur au démarrage
        Promise.all([this.pubClient.connect(), this.subClient.connect()])
            .then(() => {
                this.io.adapter(createAdapter(this.pubClient, this.subClient));
                Logger.info('[REDIS-SOCKET] Adaptateur Socket.io raccordé avec succès au cluster Redis.');
            })
            .catch((err) => Logger.error('[REDIS-SOCKET] Échec du raccordement au cluster :', err.message));
    }

    init(sessionMiddleware, currentOnAirState, getRecentActivity, onToggleRequested, onUserActive, onUserInactive, validateWidgetKey) {
        this.io.use((socket, next) => {
            sessionMiddleware(socket.request, {}, next);
        });

        this.io.on('connection', async (socket) => {
            let userId = socket.request.session?.userId;
            const widgetKey = socket.handshake.query.widgetKey; 
            let isWidget = false;

            if (!userId && widgetKey && validateWidgetKey) {
                const authenticatedUserId = await validateWidgetKey(widgetKey);
                if (authenticatedUserId) {
                    userId = authenticatedUserId;
                    isWidget = true;
                }
            }

            if (!userId) {
                socket.disconnect(true);
                return;
            }

            const userRoom = `user_room_${userId}`;
            socket.join(userRoom);

            if (isWidget) {
                Logger.info(`[SocketManager] 🖥️ Widget OBS connecté (User ${userId})`);
                socket.on('disconnect', () => Logger.info(`[SocketManager] 🖥️ Widget OBS déconnecté (User ${userId})`));
                return; 
            }

            // ⚡ fetchSockets() interroge désormais le cluster Redis pour compter les onglets sur TOUS les conteneurs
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
                // ⚡ Compte les onglets restants sur l'ensemble du cluster
                const remainingWebSockets = await this._getWebSocketsInRoom(userRoom);
                Logger.info(`[SocketManager] 📴 Déconnexion Web. (Reste ${remainingWebSockets.length} onglet(s) pour User ${userId})`);

                if (remainingWebSockets.length === 0) onUserInactive(userId);
            });
        });
    }

    async _getWebSocketsInRoom(roomName) {
        const allSockets = await this.io.in(roomName).fetchSockets();
        return allSockets.filter(s => !s.handshake.query.widgetKey);
    }

    // ⚡ Ces méthodes diffusent désormais à travers Redis automatiquement
    broadcastMessage(userId, msg) { this.io.to(`user_room_${userId}`).emit('chat-message', msg); }
    broadcastEvent(userId, event) { this.io.to(`user_room_${userId}`).emit('new-stream-event', event); }
    broadcastMemberList(userId, update) { this.io.to(`user_room_${userId}`).emit('member-list-update', update); }
    broadcastOnAirState(userId, isOnAir) { this.io.to(`user_room_${userId}`).emit('onair-status-update', { isOnAir }); }
}

module.exports = SocketHandler;
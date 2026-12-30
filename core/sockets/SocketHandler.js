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

    init(sessionMiddleware, currentOnAirState, getRecentActivity, onToggleRequested, onUserActive, onUserInactive, validateWidgetKey, onObsStreamingState = null) {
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

            // On compte TOUS les sockets (Web + Widgets) pour maintenir la RAM active
            const allSockets = await this.io.in(userRoom).fetchSockets();
            
            // Si c'est la toute première connexion (Web ou Widget), on réveille les services
            if (allSockets.length === 1) onUserActive(userId);

            // Pont natif OBS Studio (0 quota API) : capte le démarrage/arrêt matériel du flux d'encodage OBS
            if (typeof onObsStreamingState === 'function') {
                socket.on('obs-streaming-state', (payload) => {
                    if (payload && typeof payload.streaming === 'boolean') {
                        onObsStreamingState(userId, payload.streaming);
                    }
                });
            }

            if (isWidget) {
                Logger.info(`[SocketManager] 🖥️ Widget OBS connecté (User ${userId})`);
                socket.on('disconnect', async () => {
                    Logger.info(`[SocketManager] 🖥️ Widget OBS déconnecté (User ${userId})`);
                    
                    // On recompte après la déconnexion
                    const remaining = await this.io.in(userRoom).fetchSockets();
                    if (remaining.length === 0) onUserInactive(userId);
                });
                return; // On arrête l'initialisation ici pour les widgets (pas d'envoi d'historique UI)
            }

            // --- Logique spécifique à l'UI Web ---
            const webSocketsCount = allSockets.filter(s => !s.handshake.query.widgetKey).length;
            Logger.info(`[SocketManager] 👥 Connexion Web. (${webSocketsCount} onglet(s) pour User ${userId})`);

            socket.emit('onair-status-update', { isOnAir: currentOnAirState(userId) });

            if (getRecentActivity) {
                try {
                    const history = await getRecentActivity(userId);
                    socket.emit('activity-history', history);
                } catch (e) {
                    Logger.error(`[SocketManager] Échec historique (User: ${userId}) :`, e.message);
                }
            }

            socket.on('toggle-onair-force', () => onToggleRequested(userId));

            socket.on('disconnect', async () => {
                const remaining = await this.io.in(userRoom).fetchSockets();
                Logger.info(`[SocketManager] 📴 Déconnexion Web. (Reste ${remaining.length} socket(s) au total pour User ${userId})`);

                // Si plus aucun web ni widget, on lance la purge de 10 minutes
                if (remaining.length === 0) onUserInactive(userId);
            });
        });
    }

    // ⚡ Ces méthodes diffusent désormais à travers Redis automatiquement
    broadcastMessage(userId, msg) { this.io.to(`user_room_${userId}`).emit('chat-message', msg); }
    broadcastEvent(userId, event) { this.io.to(`user_room_${userId}`).emit('new-stream-event', event); }
    broadcastMemberList(userId, update) { this.io.to(`user_room_${userId}`).emit('member-list-update', update); }
    broadcastOnAirState(userId, isOnAir) { this.io.to(`user_room_${userId}`).emit('onair-status-update', { isOnAir }); }
    broadcastOverlayUpdate(userId, payload) { this.io.to(`user_room_${userId}`).emit('overlay-config-updated', payload); }

    async disconnectWidgetSockets(userId) {
        const userRoom = `user_room_${userId}`;
        const sockets = await this.io.in(userRoom).fetchSockets();
        let disconnectedCount = 0;
        for (const s of (sockets || [])) {
            if (s.handshake?.query?.widgetKey) {
                try { s.emit('widget-key-revoked'); } catch (_) {}
                s.disconnect(true);
                disconnectedCount++;
            }
        }
        if (disconnectedCount > 0) {
            Logger.info(`[SocketManager] 🔒 ${disconnectedCount} socket(s) Widget OBS révoqué(s) pour User ${userId}.`);
        }
        return disconnectedCount;
    }

    async close() {
        await new Promise((resolve) => {
            if (this.io && typeof this.io.close === 'function') this.io.close(() => resolve());
            else resolve();
        });
        await Promise.allSettled([
            this.subClient?.quit?.(),
            this.pubClient?.quit?.()
        ]);
    }
}

module.exports = SocketHandler;
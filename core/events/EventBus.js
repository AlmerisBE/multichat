const EventEmitter = require('events');
const crypto = require('crypto');
const { createClient } = require('redis');
const Logger = require('../utils/Logger');

class EventBus {
    constructor() {
        this.instanceId = crypto.randomUUID();
        // ⚡ Maintien des bus locaux pour redistribuer les messages interceptés sur le cluster
        this.globalBus = new EventEmitter();
        this.globalBus.setMaxListeners(50);
        this.userBuses = new Map();

        // ⚡ Initialisation des clients Redis (Un pour publier, un pour écouter)
        const redisUrl = process.env.REDIS_URL || 'redis://redis:6379';
        this.pubClient = createClient({ url: redisUrl });
        this.subClient = this.pubClient.duplicate();

        // Tolérance aux pannes
        this.pubClient.on('error', (err) => Logger.error('[REDIS-BUS] Erreur PubClient :', err.message));
        this.subClient.on('error', (err) => Logger.error('[REDIS-BUS] Erreur SubClient :', err.message));

        this._initializeRedis().catch(err => Logger.error('[REDIS-BUS] Échec initialisation :', err.message));
    }

    /**
     * @private
     * Démarre la connexion asynchrone et souscrit aux canaux de l'infrastructure
     */
    async _initializeRedis() {
        await Promise.all([this.pubClient.connect(), this.subClient.connect()]);
        Logger.info('[REDIS-BUS] EventBus raccordé au cluster Redis avec succès.');

        // 1. Écoute du canal global (relais inter-conteneurs uniquement)
        await this.subClient.subscribe('focal:bus:global', (message) => {
            try {
                const { senderId, eventName, payload } = JSON.parse(message);
                if (senderId === this.instanceId) return;
                this.globalBus.emit(eventName, payload);
            } catch (e) {
                Logger.error('[REDIS-BUS] Erreur de parsing global :', e.message);
            }
        });

        // 2. Écoute dynamique des canaux utilisateurs (relais inter-conteneurs uniquement)
        await this.subClient.pSubscribe('focal:bus:user:*', (message, channel) => {
            try {
                const { senderId, eventName, payload } = JSON.parse(message);
                if (senderId === this.instanceId) return;

                const userIdStr = channel.split(':').pop();
                const userIdInt = parseInt(userIdStr, 10);
                const activeId = this.userBuses.has(userIdInt) ? userIdInt : (this.userBuses.has(userIdStr) ? userIdStr : null);

                if (activeId !== null) {
                    this.userBuses.get(activeId).emit(eventName, payload);
                }
            } catch (e) {
                Logger.error('[REDIS-BUS] Erreur de parsing utilisateur :', e.message);
            }
        });
    }

    /**
     * Récupère ou instancie un bus isolé (Local) pour un locataire précis
     * @private
     */
    _getUserBus(userId) {
        if (!this.userBuses.has(userId)) {
            const bus = new EventEmitter();
            bus.setMaxListeners(20); 
            this.userBuses.set(userId, bus);
        }
        return this.userBuses.get(userId);
    }

    /**
     * ⚡ Émission distribuée : Publie l'événement sur le cluster Redis.
     * C'est Redis qui se chargera de le renvoyer à l'EventBus de CHAQUE conteneur.
     */
    emit(eventName, payload) {
        const userId = payload?.userId;

        // 1. Routage local immédiat (latence nulle en mémoire, résilient même avant connexion Redis)
        if (userId !== undefined && userId !== null) {
            const userIdInt = typeof userId === 'string' ? parseInt(userId, 10) : userId;
            const activeId = this.userBuses.has(userId)
                ? userId
                : (this.userBuses.has(userIdInt) ? userIdInt : (this.userBuses.has(String(userId)) ? String(userId) : null));
            if (activeId !== null) {
                this.userBuses.get(activeId).emit(eventName, payload);
            }
        }
        this.globalBus.emit(eventName, payload);

        // 2. Propagation inter-conteneurs via Redis (ignorée localement grâce à senderId)
        const serializedMessage = JSON.stringify({ senderId: this.instanceId, eventName, payload });
        if (userId !== undefined && userId !== null) {
            this.pubClient.publish(`focal:bus:user:${userId}`, serializedMessage)
                .catch((err) => Logger.error('[REDIS-BUS] Échec publication utilisateur :', err.message));
        }
        this.pubClient.publish('focal:bus:global', serializedMessage)
            .catch((err) => Logger.error('[REDIS-BUS] Échec publication globale :', err.message));
    }

    /**
     * ⚡ Souscription : Se branche sur le bus local (redistributeur du trafic Redis)
     */
    on(eventName, listener, userId = null) {
        if (userId) {
            this._getUserBus(userId).on(eventName, listener);
        } else {
            this.globalBus.on(eventName, listener);
        }
    }

    /**
     * ⚡ Retrait d'un écouteur local
     */
    off(eventName, listener, userId = null) {
        if (userId && this.userBuses.has(userId)) {
            this._getUserBus(userId).off(eventName, listener);
        } else if (!userId) {
            this.globalBus.off(eventName, listener);
        }
    }

    /**
     * 🧹 Garbage Collector : Purge définitivement le canal local en mémoire
     */
    clearUser(userId) {
        if (this.userBuses.has(userId)) {
            this.userBuses.get(userId).removeAllListeners();
            this.userBuses.delete(userId);
        }
    }

    async close() {
        for (const userId of this.userBuses.keys()) {
            this.clearUser(userId);
        }
        this.globalBus.removeAllListeners();
        await Promise.allSettled([
            this.subClient?.quit?.(),
            this.pubClient?.quit?.()
        ]);
    }
}

module.exports = EventBus;
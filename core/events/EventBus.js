const EventEmitter = require('events');
const { createClient } = require('redis');
const Logger = require('../utils/Logger');

class EventBus {
    constructor() {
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

        // 1. Écoute du canal global
        await this.subClient.subscribe('focal:bus:global', (message) => {
            try {
                const { eventName, payload } = JSON.parse(message);
                this.globalBus.emit(eventName, payload);
            } catch (e) {
                Logger.error('[REDIS-BUS] Erreur de parsing global :', e.message);
            }
        });

        // 2. Écoute dynamique des canaux utilisateurs (Pattern Subscription)
        await this.subClient.pSubscribe('focal:bus:user:*', (message, channel) => {
            try {
                // Extraction de l'ID utilisateur à partir du canal (ex: focal:bus:user:42 -> "42")
                const userIdStr = channel.split(':').pop(); 
                const { eventName, payload } = JSON.parse(message);
                
                // On vérifie si ce conteneur précis héberge cet utilisateur (string ou int)
                const userIdInt = parseInt(userIdStr, 10);
                const activeId = this.userBuses.has(userIdInt) ? userIdInt : (this.userBuses.has(userIdStr) ? userIdStr : null);

                if (activeId) {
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
        const serializedMessage = JSON.stringify({ eventName, payload });
        
        // 1. Routage strict vers le locataire (si spécifié)
        if (userId) {
            this.pubClient.publish(`focal:bus:user:${userId}`, serializedMessage).catch(console.error);
        }
        
        // 2. Propagation système global
        this.pubClient.publish('focal:bus:global', serializedMessage).catch(console.error);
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
}

module.exports = EventBus;
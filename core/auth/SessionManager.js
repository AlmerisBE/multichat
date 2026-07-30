const session = require('express-session');
const RedisStore = require('connect-redis').default; // L'adaptateur Redis pour Express
const { createClient } = require('redis');
const Logger = require('../utils/Logger');

class SessionManager {
    constructor() {
        // La Map locale reste pour l'instant (nous la migrerons sur Redis plus tard)
        this.cleanupTimers = new Map();

        // ⚡ Initialisation du client Redis
        this.redisClient = createClient({
            url: process.env.REDIS_URL || 'redis://localhost:6379'
        });

        // Gestion des événements Redis pour le monitoring
        this.redisClient.on('error', (err) => Logger.error('[REDIS] Erreur de session :', err.message));
        this.redisClient.on('connect', () => Logger.info('[REDIS] Connecté au magasin de sessions central.'));

        // Démarrage de la connexion réseau
        this.redisClient.connect().catch(console.error);
    }

    /**
     * Initialise et retourne le Middleware de session Express
     */
    createMiddleware() {
        return session({
            // ⚡ Le store SQLite est remplacé par le store Redis
            store: new RedisStore({
                client: this.redisClient,
                prefix: 'focal:sess:', // Préfixe propre pour identifier les clés dans Redis
            }),
            secret: process.env.SESSION_SECRET || 'un_secret_tres_robuste_almeris',
            resave: false, // Inutile avec Redis (optimisation des écritures)
            saveUninitialized: false, // Évite de stocker des sessions vides pour les visiteurs non loggués
            cookie: {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: 'lax',
                maxAge: 24 * 60 * 60 * 1000 // 24h par défaut
            }
        });
    }

    /**
     * Interrompt le compte à rebours de purge si l'utilisateur ouvre un onglet
     */
    handleUserActive(userId) {
        if (this.cleanupTimers.has(userId)) {
            clearTimeout(this.cleanupTimers.get(userId));
            this.cleanupTimers.delete(userId);
            Logger.info(`[SessionManager] 👤 Utilisateur ${userId} de retour. Annulation de la purge mémoire.`);
        }
    }

    /**
     * Démarre un compte à rebours de 10 minutes à la fermeture du dernier onglet
     */
    handleUserInactive(userId, onTimeoutCallback) {
        Logger.info(`[SessionManager] 👻 Utilisateur ${userId} inactif (0 onglet). Lancement du timer de purge (10 min)...`);
        
        const timer = setTimeout(() => {
            Logger.info(`[SessionManager] ⏳ Expiration de la période de grâce pour l'utilisateur ${userId}.`);
            
            if (onTimeoutCallback) {
                onTimeoutCallback(userId);
            }
            
            this.cleanupTimers.delete(userId);
        }, 10 * 60 * 1000);

        this.cleanupTimers.set(userId, timer);
    }
}

module.exports = SessionManager;
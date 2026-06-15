const session = require('express-session');
const SQLiteStore = require('connect-sqlite3')(session);
const Logger = require('../utils/Logger');

class SessionManager {
    constructor() {
        this.cleanupTimers = new Map();
    }

    /**
     * Initialise et retourne le Middleware de session Express
     */
    createMiddleware() {
        return session({
            store: new SQLiteStore({
                dir: './data',
                db: 'sessions.db',
                concurrentDB: true
            }),
            secret: process.env.SESSION_SECRET || 'un_secret_tres_robuste_almeris',
            resave: false,
            saveUninitialized: false,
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
            
            // On exécute la routine de nettoyage passée par le serveur (Arrêt OnAir, destruction des sockets...)
            if (onTimeoutCallback) {
                onTimeoutCallback(userId);
            }
            
            this.cleanupTimers.delete(userId);
        }, 10 * 60 * 1000); // 10 minutes

        this.cleanupTimers.set(userId, timer);
    }
}

module.exports = SessionManager;
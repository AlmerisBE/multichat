const session = require('express-session');
const { RedisStore } = require('connect-redis'); 
const { createClient } = require('redis');
const Logger = require('../utils/Logger');

class SessionManager {
    constructor() {
        this.cleanupTimers = new Map();

        this.redisClient = createClient({
            url: process.env.REDIS_URL || 'redis://redis:6379'
        });

        this.redisClient.on('error', (err) => Logger.error('[REDIS] Erreur de session :', err.message));
        this.redisClient.on('connect', () => Logger.info('[REDIS] Connecté au magasin de sessions central.'));

        this.redisClient.connect().catch(console.error);
    }

    createMiddleware() {
        if (process.env.NODE_ENV === 'production' && !process.env.SESSION_SECRET) {
            Logger.warn('[SessionManager] ATTENTION : SESSION_SECRET non défini en production !');
        }
        return session({
            store: new RedisStore({
                client: this.redisClient,
                prefix: 'focal:sess:',
            }),
            secret: process.env.SESSION_SECRET || 'un_secret_tres_robuste_almeris',
            resave: false,
            saveUninitialized: false,
            cookie: {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: 'lax',
                maxAge: 24 * 60 * 60 * 1000
            }
        });
    }

    handleUserActive(userId) {
        if (this.cleanupTimers.has(userId)) {
            clearTimeout(this.cleanupTimers.get(userId));
            this.cleanupTimers.delete(userId);
            Logger.info(`[SessionManager] 👤 Utilisateur ${userId} de retour. Annulation de la purge mémoire.`);
        }
    }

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

    async close() {
        for (const timer of this.cleanupTimers.values()) {
            clearTimeout(timer);
        }
        this.cleanupTimers.clear();
        await this.redisClient?.quit?.();
    }
}

module.exports = SessionManager;
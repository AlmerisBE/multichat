const BasePlugin = require('../../core/plugins/BasePlugin');
const Logger = require('../../core/utils/Logger');
const express = require('express');
const path = require('path');
const requirePermission = require('../../core/auth/rbac');

class AnalyticsPlugin extends BasePlugin {
    constructor(context) {
        super(context);
        this.sessions = new Map();

        // 🟢 ÉCOUTEUR 1 : Cycle de vie du Stream
        this.context.eventBus.on('onAirStatusChanged', async ({ userId, online }) => {
            if (online) this._startSession(userId);
            else this._stopSession(userId);
        });

        // 💬 ÉCOUTEUR 2 : Compteur de vélocité et d'engagement par plateforme dynamique
        this.context.eventBus.on('chatMessage', ({ userId, msg }) => {
            const session = this.sessions.get(userId);
            if (session && msg.platform) {
                session.messagesCount[msg.platform] = (session.messagesCount[msg.platform] || 0) + 1;
                
                if (!session.activeUsers[msg.platform]) session.activeUsers[msg.platform] = new Set();
                if (msg.author) session.activeUsers[msg.platform].add(msg.author);
            }
        });

        // 🎬 ÉCOUTEUR 3 : Compteur de médias joués par la régie
        this.context.eventBus.on('mediaPlayed', ({ userId, platform }) => {
            const session = this.sessions.get(userId);
            if (session && platform) {
                session.mediaPlayedCount[platform] = (session.mediaPlayedCount[platform] || 0) + 1;
            }
        });
    }

    async _startSession(userId) {
        if (this.sessions.has(userId)) return;

        try {
            const sessionId = await this.context.db.startStreamSession(userId);
            Logger.info(`[ANALYTICS] 📊 Nouvelle session de collecte initiée (ID: ${sessionId})`);

            const intervalId = setInterval(() => this._collectMetricsTick(userId, sessionId), 5 * 60 * 1000);
            
            // ⚡ STRUCTURE AGNOSTIQUE : Vide au départ, elle se remplira selon les plateformes actives
            this.sessions.set(userId, { 
                sessionId, 
                intervalId, 
                messagesCount: {}, 
                mediaPlayedCount: {},
                activeUsers: {} 
            });

            setTimeout(() => this._collectMetricsTick(userId, sessionId), 30000);

        } catch (err) {
            Logger.error("[ANALYTICS] Erreur au démarrage de la session :", err.message);
        }
    }

    async _stopSession(userId) {
        const session = this.sessions.get(userId);
        if (!session) return;

        clearInterval(session.intervalId);
        try {
            await this.context.db.endStreamSession(session.sessionId);
            Logger.info(`[ANALYTICS] 🛑 Session de collecte ${session.sessionId} clôturée.`);
        } catch (err) {
            Logger.error("[ANALYTICS] Erreur lors de la clôture :", err.message);
        }
        this.sessions.delete(userId);
    }

    /**
     * Fusionne les métriques internes de l'EventBus avec les métriques externes des plugins de plateformes
     * @private
     */
    async _collectMetricsTick(userId, sessionId) {
        const session = this.sessions.get(userId);
        if (!session) return;

        // 1. Capture instantanée (Clone sécurisé)
        const messagesCount = { ...session.messagesCount };
        const mediaPlayedCount = { ...session.mediaPlayedCount };
        const activeUsers = {};
        for (const [plat, set] of Object.entries(session.activeUsers)) {
            activeUsers[plat] = set.size;
        }
        
        // Remise à zéro propre pour le cycle suivant
        session.messagesCount = {};
        session.mediaPlayedCount = {};
        session.activeUsers = {};

        let totalLiveViewers = 0;
        let combinedGameName = "Just Chatting";

        // 2. ⚡ SONDAGE TOTALEMENT AGNOSTIQUE : On interroge toutes les machines allumées
        const externalMetrics = await this.context.platforms.getMetrics(userId);

        // 3. Fusion des données (On prend la liste de toutes les plateformes qui ont eu de l'activité ou qui sont allumées)
        const allPlatforms = new Set([...Object.keys(messagesCount), ...Object.keys(mediaPlayedCount), ...Object.keys(externalMetrics)]);

        for (const platformName of allPlatforms) {
            const ext = externalMetrics[platformName] || { viewers: 0, gameName: null };
            const msgs = messagesCount[platformName] || 0;
            const media = mediaPlayedCount[platformName] || 0;
            const chatters = activeUsers[platformName] || 0;

            totalLiveViewers += ext.viewers;
            
            // ⚡ AGNOSTIQUE : On prend le nom du jeu que si la plateforme juge pertinent de l'envoyer
            if (ext.gameName) {
                combinedGameName = ext.gameName; 
            }

            // On ne loggue en BDD que s'il y a des données valables
            if (ext.viewers > 0 || msgs > 0 || media > 0) {
                await this.context.db.logStreamMetric(
                    sessionId, 
                    platformName, 
                    ext.gameName || 'Just Chatting', // Fallback standard en BDD
                    ext.viewers, 
                    chatters, 
                    msgs, 
                    media
                );
            }
        }

        // 4. Émission au Front-end
        this.context.sockets.io.to(`user_room_${userId}`).emit('stream-metrics-update', {
            totalViewers: totalLiveViewers,
            gameName: combinedGameName
        });
    }

    /**
     * ⚡ EXPOSITION API & MICRO-FRONTEND
     */
    registerRoutes(router, isAuthenticated) {
        // Montage du dossier public
        router.use('/assets/analytics', express.static(path.join(__dirname, 'public')));
        
        // Lecture et remplacement dynamique du fichier HTML
        router.get('/analytics', isAuthenticated, (req, res) => {
            const fs = require('fs');
            try {
                let content = fs.readFileSync(path.join(__dirname, 'public/analytics.html'), 'utf8');
                content = content.replace(/\?v=APP_VERSION/g, `?v=${res.locals.appVersion}`);
                res.send(content);
            } catch (e) {
                res.status(500).send("Erreur HTML.");
            }
        });
        
        // API : Liste des sessions
        router.get('/api/analytics/sessions', isAuthenticated, async (req, res) => {
            try { res.json(await this.context.db.getStreamSessions(req.session.userId)); }
            catch (e) { res.status(500).json({ error: e.message }); }
        });

        // API : Détail des métriques d'une session
        router.get('/api/analytics/sessions/:id', isAuthenticated, async (req, res) => {
            try {
                // Sécurité : On vérifie que la session appartient bien à cet utilisateur
                const sessions = await this.context.db.getStreamSessions(req.session.userId, 100);
                if (!sessions.find(s => s.id == req.params.id)) return res.status(403).json({ error: "Accès refusé" });
                
                res.json(await this.context.db.getSessionMetrics(req.params.id));
            }
            catch (e) { res.status(500).json({ error: e.message }); }
        });

        // API : Statistiques globales pour la cartographie
        router.get('/api/analytics/global', isAuthenticated, async (req, res) => {
            try { res.json(await this.context.db.getGlobalSessionStats(req.session.userId)); }
            catch (e) { res.status(500).json({ error: e.message }); }
        });
    }

    /**
     * ⚡ MANIFESTE AGNOSTIQUE
     */
    getManifest() {
        return {
            id: 'analytics',
            name: 'Statistiques',
            icon: '📊',
            path: '/analytics',
            description: 'Analysez les performances de vos diffusions passées (spectateurs, rétention, vélocité du chat).',
            actionText: 'Voir les rapports',
            requiredPermission: 'view_analytics'
        };
    }
}

module.exports = AnalyticsPlugin;
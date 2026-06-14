const BasePlugin = require('../../core/plugins/BasePlugin');
const Logger = require('../../core/utils/Logger');
const express = require('express');
const path = require('path');

class AnalyticsPlugin extends BasePlugin {
    constructor(context) {
        super(context);
        this.sessions = new Map();

        this.context.eventBus.on('onAirStatusChanged', async ({ userId, online }) => {
            if (online) this._startSession(userId);
            else this._stopSession(userId);
        });

        this.context.eventBus.on('chatMessage', ({ userId, msg }) => {
            const session = this.sessions.get(userId);
            if (session && msg.platform && msg.author) {
                const authorLower = msg.author.toLowerCase();
                const isIgnored = session.ignoredBots && session.ignoredBots.includes(authorLower);

                // ⚡ TRI : On sépare les organiques des bots
                if (isIgnored) {
                    session.ignoredMessagesCount[msg.platform] = (session.ignoredMessagesCount[msg.platform] || 0) + 1;
                    if (!session.ignoredUsers[msg.platform]) session.ignoredUsers[msg.platform] = new Set();
                    session.ignoredUsers[msg.platform].add(authorLower);
                } else {
                    session.messagesCount[msg.platform] = (session.messagesCount[msg.platform] || 0) + 1;
                    if (!session.activeUsers[msg.platform]) session.activeUsers[msg.platform] = new Set();
                    session.activeUsers[msg.platform].add(authorLower);
                }
            }
        });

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
            const ignoredBots = await this.context.db.getUserBots(userId);

            Logger.info(`[ANALYTICS] 📊 Nouvelle session (ID: ${sessionId}). Bots filtrés : ${ignoredBots.length}`);
            const intervalId = setInterval(() => this._collectMetricsTick(userId, sessionId), 5 * 60 * 1000);
            
            // ⚡ RAM : Ajout des structures de données pour les bots
            this.sessions.set(userId, { 
                sessionId, intervalId, 
                messagesCount: {}, mediaPlayedCount: {}, activeUsers: {},
                ignoredMessagesCount: {}, ignoredUsers: {}, ignoredBots
            });
            setTimeout(() => this._collectMetricsTick(userId, sessionId), 30000);
        } catch (err) { Logger.error("[ANALYTICS] Erreur au démarrage :", err.message); }
    }

    async _stopSession(userId) {
        const session = this.sessions.get(userId);
        if (!session) return;
        clearInterval(session.intervalId);
        try {
            await this.context.db.endStreamSession(session.sessionId);
            Logger.info(`[ANALYTICS] 🛑 Session de collecte ${session.sessionId} clôturée.`);
        } catch (err) { Logger.error("[ANALYTICS] Erreur lors de la clôture :", err.message); }
        this.sessions.delete(userId);
    }

    async _collectMetricsTick(userId, sessionId) {
        const session = this.sessions.get(userId);
        if (!session) return;

        // Copie de l'état
        const messagesCount = { ...session.messagesCount };
        const mediaPlayedCount = { ...session.mediaPlayedCount };
        const ignoredMessagesCount = { ...session.ignoredMessagesCount };
        
        const activeUsers = {};
        for (const [plat, set] of Object.entries(session.activeUsers)) { activeUsers[plat] = set.size; }
        
        const ignoredUsers = {};
        for (const [plat, set] of Object.entries(session.ignoredUsers)) { ignoredUsers[plat] = set.size; }
        
        // Reset RAM
        session.messagesCount = {}; session.mediaPlayedCount = {}; session.activeUsers = {};
        session.ignoredMessagesCount = {}; session.ignoredUsers = {};

        let totalLiveViewers = 0; let combinedGameName = "Just Chatting";
        const externalMetrics = await this.context.platforms.getMetrics(userId);
        const allPlatforms = new Set([...Object.keys(messagesCount), ...Object.keys(ignoredMessagesCount), ...Object.keys(externalMetrics)]);

        for (const platformName of allPlatforms) {
            const ext = externalMetrics[platformName] || { viewers: 0, gameName: null };
            const msgs = messagesCount[platformName] || 0;
            const media = mediaPlayedCount[platformName] || 0;
            const chatters = activeUsers[platformName] || 0;
            const iMsgs = ignoredMessagesCount[platformName] || 0;
            const iChatters = ignoredUsers[platformName] || 0;

            totalLiveViewers += ext.viewers;
            if (ext.gameName) combinedGameName = ext.gameName;

            // ⚡ BDD : On enregistre si n'importe laquelle des statistiques a bougé
            if (ext.viewers > 0 || msgs > 0 || media > 0 || iMsgs > 0) {
                await this.context.db.logStreamMetric(sessionId, platformName, ext.gameName || 'Just Chatting', ext.viewers, chatters, msgs, media, iChatters, iMsgs);
            }
        }

        this.context.sockets.io.to(`user_room_${userId}`).emit('stream-metrics-update', { totalViewers: totalLiveViewers, gameName: combinedGameName });
    }

    /**
     * ⚡ EXPOSITION DES INTERFACES ET ROUTAGES DU MODULE
     */
    registerRoutes(router, isAuthenticated, requirePermission) {
        router.use('/assets/analytics', express.static(path.join(__dirname, 'public')));
        
        const renderHtml = (fileName) => {
            return (req, res) => {
                const fs = require('fs');
                try {
                    let content = fs.readFileSync(path.join(__dirname, `public/${fileName}`), 'utf8');
                    content = content.replace(/\?v=APP_VERSION/g, `?v=${res.locals.appVersion}`);
                    res.send(content);
                } catch (e) { res.status(500).send(`Erreur de chargement du module analytique : ${fileName}`); }
            };
        };

        // Vues existantes
        router.get('/analytics-sessions', isAuthenticated, requirePermission('view_analytics'), renderHtml('analytics-sessions.html'));
        router.get('/analytics-time', isAuthenticated, requirePermission('view_analytics'), renderHtml('analytics-time.html'));
        
        // ⚡ NOUVELLES VUES ARCHITECTURALES
        router.get('/analytics-retention', isAuthenticated, requirePermission('view_analytics'), renderHtml('analytics-retention.html'));
        router.get('/analytics-velocity', isAuthenticated, requirePermission('view_analytics'), renderHtml('analytics-velocity.html'));
        router.get('/analytics-conversion', isAuthenticated, requirePermission('view_analytics'), renderHtml('analytics-conversion.html'));
        router.get('/sessions-manager', isAuthenticated, requirePermission('view_analytics'), renderHtml('sessions-manager.html')); // ⚡ NOUVELLE VUE

        // ⚡ ROUTE DE SUPPRESSION
        router.delete('/api/analytics/sessions/:id', isAuthenticated, requirePermission('view_analytics'), async (req, res) => {
            try {
                await this.context.db.deleteStreamSession(req.params.id, req.session.userId);
                res.json({ success: true });
            } catch (e) { res.status(500).json({ error: e.message }); }
        });
        
        // Protocoles REST API (Partagés)
        router.get('/api/analytics/sessions', isAuthenticated, requirePermission('view_analytics'), async (req, res) => {
            try { res.json(await this.context.db.getStreamSessions(req.session.userId)); }
            catch (e) { res.status(500).json({ error: e.message }); }
        });

        router.get('/api/analytics/sessions/:id', isAuthenticated, requirePermission('view_analytics'), async (req, res) => {
            try {
                const sessions = await this.context.db.getStreamSessions(req.session.userId, 100);
                if (!sessions.find(s => s.id == req.params.id)) return res.status(403).json({ error: "Accès refusé" });
                res.json(await this.context.db.getSessionMetrics(req.params.id));
            } catch (e) { res.status(500).json({ error: e.message }); }
        });

        // API : Événements financiers et sociaux liés à une session précise
        router.get('/api/analytics/sessions/:id/events', isAuthenticated, requirePermission('view_analytics'), async (req, res) => {
            try { res.json(await this.context.db.getSessionEvents(req.params.id, req.session.userId)); }
            catch (e) { res.status(500).json({ error: e.message }); }
        });

        router.get('/api/analytics/global', isAuthenticated, requirePermission('view_analytics'), async (req, res) => {
            try { res.json(await this.context.db.getGlobalSessionStats(req.session.userId)); }
            catch (e) { res.status(500).json({ error: e.message }); }
        });

        router.get('/analytics-bots', isAuthenticated, requirePermission('view_analytics'), renderHtml('analytics-bots.html')); // ⚡ VUE

        // ⚡ API LECTURE/ÉCRITURE
        router.get('/api/analytics/bots', isAuthenticated, requirePermission('view_analytics'), async (req, res) => {
            try { res.json(await this.context.db.getUserBots(req.session.userId)); }
            catch (e) { res.status(500).json({ error: e.message }); }
        });

        router.put('/api/analytics/bots', isAuthenticated, requirePermission('view_analytics'), express.json(), async (req, res) => {
            try {
                const bots = Array.isArray(req.body.bots) ? req.body.bots.map(b => b.toLowerCase().trim()) : [];
                await this.context.db.updateUserBots(req.session.userId, bots);
                res.json({ success: true });
            } catch (e) { res.status(500).json({ error: e.message }); }
        });
    }

    /**
     * ⚡ MANIFESTE MULTI-PAGES AGNOSTIQUE (Enrichi)
     */
    getManifest() {
        return [
            {
                id: 'analytics_sessions', name: 'Spectateurs par session', icon: '📈', path: '/analytics-sessions',
                description: 'Analysez l\'évolution de l\'audience en direct, les KPI et l\'engagement pour chaque session de stream passée.',
                actionText: 'Voir les sessions', requiredPermission: 'view_analytics',
                category: 'Statistiques', order: 1
            },
            {
                id: 'analytics_time', name: 'Performance dans le temps', icon: '📊', path: '/analytics-time',
                description: 'Visualisez la cartographie globale de vos diffusions sous forme de matrice Jour/Heure/Jeu pour cibler les meilleurs créneaux.',
                actionText: 'Voir la matrice', requiredPermission: 'view_analytics',
                category: 'Statistiques', order: 2
            },
            {
                id: 'analytics_retention', name: 'Rétention d\'Audience', icon: '🧲', path: '/analytics-retention',
                description: 'Identifiez les moments forts et faibles de vos streams en mesurant l\'attrition et le taux de retour des spectateurs.',
                actionText: 'Analyser la rétention', requiredPermission: 'view_analytics',
                category: 'Statistiques', order: 3
            },
            {
                id: 'analytics_velocity', name: 'Vélocité du Chat', icon: '⚡', path: '/analytics-velocity',
                description: 'Évaluez le dynamisme réel de votre communauté en calculant la fréquence et le type de messages par spectateur actif.',
                actionText: 'Mesurer la vélocité', requiredPermission: 'view_analytics',
                category: 'Statistiques', order: 4
            },
            {
                id: 'analytics_conversion', name: 'Conversion & ROI', icon: '💎', path: '/analytics-conversion',
                description: 'Croisez vos données d\'audience avec vos revenus (Subs, Cheers) pour identifier vos jeux et segments les plus rentables.',
                actionText: 'Suivre la conversion', requiredPermission: 'view_analytics',
                category: 'Statistiques', order: 5
            },
            {
                id: 'sessions_manager', name: 'Gestion des Sessions', icon: '🗑️', path: '/sessions-manager',
                description: 'Gérez l\'historique de vos sessions de stream et purgez les données erronées ou les tests inutiles.',
                actionText: 'Gérer les données', requiredPermission: 'view_analytics',
                category: 'Réglages', order: 3
            },
            {
                id: 'analytics_bots', name: 'Filtre d\'Exclusion (Bots)', icon: '🤖', path: '/analytics-bots',
                description: 'Excluez les bots (Nightbot, etc.) de vos statistiques pour garantir des métriques 100% organiques.',
                actionText: 'Gérer la liste', requiredPermission: 'view_analytics',
                category: 'Réglages', order: 4
            }
        ];
    }
}

module.exports = AnalyticsPlugin;
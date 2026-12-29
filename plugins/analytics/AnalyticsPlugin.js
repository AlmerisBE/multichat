const BasePlugin = require('../../core/plugins/BasePlugin');
const AnalyticsController = require('./classes/AnalyticsController');
const AnalyticsDispatcher = require('./classes/AnalyticsDispatcher');
const HtmlRenderer = require('../../core/utils/HtmlRenderer');
const express = require('express');
const path = require('path');

class AnalyticsPlugin extends BasePlugin {
    constructor(context) {
        super(context);
        this.dispatcher = new AnalyticsDispatcher(this.context);

        this.context.eventBus.on('onAirStatusChanged', async ({ userId, online }) => {
            await this.dispatcher.handleOnAirStatusChanged(userId, online);
        });

        this.context.eventBus.on('chatMessage', ({ userId, msg }) => {
            this.dispatcher.handleChatMessage(userId, msg);
        });

        this.context.eventBus.on('mediaPlayed', ({ userId, platform }) => {
            this.dispatcher.handleMediaPlayed(userId, platform);
        });
    }

    registerSocket(socket, userId) {
        const latest = this.dispatcher.getLatestMetrics(userId);
        if (latest) {
            socket.emit('stream-metrics-update', latest);
        }
    }

    onUserInactive(userId) {
        this.dispatcher.clearUserMetrics(userId);
    }

    registerRoutes(router, isAuthenticated, requirePermission) {
        const controller = new AnalyticsController(this.context);

        router.use('/assets/analytics', express.static(path.join(__dirname, 'public')));

        // --- VUES ---
        router.get('/analytics-sessions', isAuthenticated, requirePermission('view_analytics'), HtmlRenderer.generate(path.join(__dirname, 'public/analytics-sessions.html')));
        router.get('/analytics-time', isAuthenticated, requirePermission('view_analytics'), HtmlRenderer.generate(path.join(__dirname, 'public/analytics-time.html')));
        router.get('/analytics-retention', isAuthenticated, requirePermission('view_analytics'), HtmlRenderer.generate(path.join(__dirname, 'public/analytics-retention.html')));
        router.get('/analytics-velocity', isAuthenticated, requirePermission('view_analytics'), HtmlRenderer.generate(path.join(__dirname, 'public/analytics-velocity.html')));
        router.get('/analytics-conversion', isAuthenticated, requirePermission('view_analytics'), HtmlRenderer.generate(path.join(__dirname, 'public/analytics-conversion.html')));
        router.get('/analytics-bots', isAuthenticated, requirePermission('view_analytics'), HtmlRenderer.generate(path.join(__dirname, 'public/analytics-bots.html')));

        // --- API REST ---
        router.get('/api/analytics/sessions', isAuthenticated, requirePermission('view_analytics'), (req, res) => controller.getSessions(req, res));
        router.get('/api/analytics/sessions/:id', isAuthenticated, requirePermission('view_analytics'), (req, res) => controller.getSessionById(req, res));
        router.get('/api/analytics/sessions/:id/events', isAuthenticated, requirePermission('view_analytics'), (req, res) => controller.getSessionEvents(req, res));
        router.get('/api/analytics/global', isAuthenticated, requirePermission('view_analytics'), (req, res) => controller.getGlobalStats(req, res));
        router.get('/api/analytics/bots', isAuthenticated, requirePermission('view_analytics'), (req, res) => controller.getBots(req, res));
        router.put('/api/analytics/bots', isAuthenticated, requirePermission('view_analytics'), express.json(), (req, res) => controller.updateBots(req, res));
        router.get('/api/users/:id/stats', isAuthenticated, requirePermission('view_users'), (req, res) => controller.getUserStats(req, res));
    }

    /**
     * ⚡ MANIFESTE MULTI-PAGES AGNOSTIQUE (Enrichi)
     */
    getManifest() {
        return [
            {
                id: 'analytics_sessions', name: 'Spectateurs par session', icon: '📈', path: '/analytics-sessions',
                description: 'Analysez l\'évolution de l\'audience en direct, les KPI et l\'engagement pour chaque session de stream passée.',
                actionText: 'analytics.action_sessions', requiredPermission: 'view_analytics',
                category: 'Statistiques', categoryOrder: 50, order: 1
            },
            {
                id: 'analytics_time', name: 'Performance dans le temps', icon: '📊', path: '/analytics-time',
                description: 'Visualisez la cartographie globale de vos diffusions sous forme de matrice Jour/Heure/Jeu pour cibler les meilleurs créneaux.',
                actionText: 'analytics.action_time', requiredPermission: 'view_analytics',
                category: 'Statistiques', categoryOrder: 50, order: 2
            },
            {
                id: 'analytics_retention', name: 'Rétention d\'Audience', icon: '🧲', path: '/analytics-retention',
                description: 'Identifiez les moments forts et faibles de vos streams en mesurant l\'attrition et le taux de retour des spectateurs.',
                actionText: 'analytics.action_retention', requiredPermission: 'view_analytics',
                category: 'Statistiques', categoryOrder: 50, order: 3
            },
            {
                id: 'analytics_velocity', name: 'Vélocité du Chat', icon: '⚡', path: '/analytics-velocity',
                description: 'Évaluez le dynamisme réel de votre communauté en calculant la fréquence et le type de messages par spectateur actif.',
                actionText: 'analytics.action_velocity', requiredPermission: 'view_analytics',
                category: 'Statistiques', categoryOrder: 50, order: 4
            },
            {
                id: 'analytics_conversion', name: 'Conversion & ROI', icon: '💎', path: '/analytics-conversion',
                description: 'Croisez vos données d\'audience avec vos revenus (Subs, Cheers) pour identifier vos jeux et segments les plus rentables.',
                actionText: 'analytics.action_conversion', requiredPermission: 'view_analytics',
                category: 'Statistiques', categoryOrder: 50, order: 5
            },
            {
                id: 'analytics_bots', name: 'Filtre d\'Exclusion (Bots)', icon: '🤖', path: '/analytics-bots',
                description: 'Excluez les bots (Nightbot, etc.) de vos statistiques pour garantir des métriques 100% organiques.',
                actionText: 'analytics.action_bots', requiredPermission: 'view_analytics',
                category: 'Réglages', categoryOrder: 75, order: 4
            }
        ];
    }
}

module.exports = AnalyticsPlugin;
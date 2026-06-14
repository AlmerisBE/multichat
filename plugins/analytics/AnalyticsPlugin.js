const BasePlugin = require('../../core/plugins/BasePlugin');
const AnalyticsController = require('./classes/AnalyticsController');
const AnalyticsDispatcher = require('./classes/AnalyticsDispatcher');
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

    registerRoutes(router, isAuthenticated, requirePermission) {
        const controller = new AnalyticsController(this.context);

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

        // --- VUES ---
        router.get('/analytics-sessions', isAuthenticated, requirePermission('view_analytics'), renderHtml('analytics-sessions.html'));
        router.get('/analytics-time', isAuthenticated, requirePermission('view_analytics'), renderHtml('analytics-time.html'));
        router.get('/analytics-retention', isAuthenticated, requirePermission('view_analytics'), renderHtml('analytics-retention.html'));
        router.get('/analytics-velocity', isAuthenticated, requirePermission('view_analytics'), renderHtml('analytics-velocity.html'));
        router.get('/analytics-conversion', isAuthenticated, requirePermission('view_analytics'), renderHtml('analytics-conversion.html'));
        router.get('/sessions-manager', isAuthenticated, requirePermission('view_analytics'), renderHtml('sessions-manager.html'));
        router.get('/analytics-bots', isAuthenticated, requirePermission('view_analytics'), renderHtml('analytics-bots.html'));

        // --- API REST ---
        router.delete('/api/analytics/sessions/:id', isAuthenticated, requirePermission('view_analytics'), (req, res) => controller.deleteSession(req, res));
        router.get('/api/analytics/sessions', isAuthenticated, requirePermission('view_analytics'), (req, res) => controller.getSessions(req, res));
        router.get('/api/analytics/sessions/:id', isAuthenticated, requirePermission('view_analytics'), (req, res) => controller.getSessionById(req, res));
        router.get('/api/analytics/sessions/:id/events', isAuthenticated, requirePermission('view_analytics'), (req, res) => controller.getSessionEvents(req, res));
        router.get('/api/analytics/global', isAuthenticated, requirePermission('view_analytics'), (req, res) => controller.getGlobalStats(req, res));
        router.get('/api/analytics/bots', isAuthenticated, requirePermission('view_analytics'), (req, res) => controller.getBots(req, res));
        router.put('/api/analytics/bots', isAuthenticated, requirePermission('view_analytics'), express.json(), (req, res) => controller.updateBots(req, res));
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
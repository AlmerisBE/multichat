const BasePlugin = require('../../core/plugins/BasePlugin');
const ScheduleController = require('./classes/ScheduleController');
const HtmlRenderer = require('../../core/utils/HtmlRenderer');
const express = require('express');
const path = require('path');

class SchedulePlugin extends BasePlugin {
    constructor(context) {
        super(context);

        // Fait le pont entre l'événement interne et le flux WebSocket de l'utilisateur
        this.context.eventBus.on('scheduleUpdated', ({ userId }) => {
            this.context.sockets.io.to(`user_room_${userId}`).emit('schedule-updated');
        });
    }

    registerRoutes(router, isAuthenticated, requirePermission) {
        const controller = new ScheduleController(this.context);

        router.use('/assets/schedule', express.static(path.join(__dirname, 'public')));

        router.get('/schedule', isAuthenticated, requirePermission('basic_features'), HtmlRenderer.generate(path.join(__dirname, 'public/schedule.html')));

        router.get('/api/schedule', isAuthenticated, requirePermission('basic_features'), (req, res) => controller.getSchedules(req, res));
        router.get('/api/schedule/next', isAuthenticated, (req, res) => controller.getNextSchedule(req, res));
        router.post('/api/schedule', isAuthenticated, requirePermission('basic_features'), express.json(), (req, res) => controller.createSchedule(req, res));
        router.put('/api/schedule/:id', isAuthenticated, requirePermission('basic_features'), express.json(), (req, res) => controller.updateSchedule(req, res));
        router.delete('/api/schedule/:id', isAuthenticated, requirePermission('basic_features'), (req, res) => controller.deleteSchedule(req, res));

        router.post('/api/schedule/generate-ai', isAuthenticated, requirePermission('basic_features'), express.json(), (req, res) => controller.generateMetadata(req, res));
    }

    getManifest() {
        return {
            id: 'schedule', name: 'Planification', icon: '📅', path: '/schedule',
            description: 'Gérez l\'agenda de vos prochaines diffusions sur Twitch et YouTube.',
            actionText: 'schedule.action_btn', requiredPermission: 'basic_features',
            category: 'Outils en direct', categoryOrder: 1, order: 4,
            globalScripts: ['/assets/schedule/js/schedule-global.js']
        };
    }
}
module.exports = SchedulePlugin;
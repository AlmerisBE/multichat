const BasePlugin = require('../../core/plugins/BasePlugin');
const ViewersController = require('./classes/ViewersController');
const ViewersDispatcher = require('./classes/ViewersDispatcher');
const express = require('express');
const path = require('path');

class ViewersPlugin extends BasePlugin {
    constructor(context) {
        super(context);
        this.activeViewersDB = new Map();

        // Instanciation du dispatcher en lui passant la Map
        this.dispatcher = new ViewersDispatcher(this.context, this.activeViewersDB);

        this.context.eventBus.on('memberListUpdate', ({ userId, payload }) => {
            this.dispatcher.processMembers(userId, payload.platform, payload.members);
        });

        this.context.eventBus.on('chatMessage', ({ userId, msg }) => {
            this.dispatcher.handleMessage(userId, msg);
        });

        this.context.eventBus.on('ignoredBotsUpdated', ({ userId, bots }) => {
            this.dispatcher.setIgnoredBots(userId, bots);
        });
    }

    registerRoutes(router, isAuthenticated, requirePermission) {
        const controller = new ViewersController(this.context);

        router.use('/assets/viewers', express.static(path.join(__dirname, 'public')));
        router.get('/viewers', isAuthenticated, requirePermission('basic_features'), (req, res) => controller.renderViewersPage(req, res));
    }

    getDispatchers() {
        return {
            members: (userId, { platform, members }) => this.dispatcher.processMembers(userId, platform, members),
            message: (userId, msg) => this.dispatcher.handleMessage(userId, msg)
        };
    }

    onUserActive(userId) {
        this.dispatcher.ensureIgnoredBotsLoaded(userId);
    }

    registerSocket(socket, userId) {
        this.dispatcher.ensureIgnoredBotsLoaded(userId).then(() => {
            socket.emit('member-list-update', this.dispatcher.getActiveSnapshot(userId));
        });
    }

    onUserInactive(userId) {
        this.activeViewersDB.delete(userId);
        this.dispatcher.clearUser(userId);
    }

    getManifest() {
        return {
            id: 'viewers', name: 'Spectateurs Actifs', icon: '👥', path: '/viewers',
            description: 'Consultez la liste centralisée des spectateurs connectés sur vos différents chats avec option de recherche instantanée.',
            actionText: 'viewers.action_btn', requiredPermission: 'basic_features',
            category: 'Outils en direct', categoryOrder: 1, order: 2
        };
    }
}
module.exports = ViewersPlugin;
const BasePlugin = require('../../core/plugins/BasePlugin');
const ViewersController = require('./ViewersController');
const express = require('express');
const path = require('path');

class ViewersPlugin extends BasePlugin {
    constructor(context) {
        super(context);
        this.activeViewersDB = new Map(); 
        
        this.context.eventBus.on('memberListUpdate', ({ userId, payload }) => {
            this._processMembers(userId, payload.platform, payload.members);
        });
        
        this.context.eventBus.on('chatMessage', ({ userId, msg }) => {
            if (msg.author && msg.platform) this._processMembers(userId, msg.platform, [msg.author]);
        });
    }

    _getViewerMap(userId) {
        if (!this.activeViewersDB.has(userId)) this.activeViewersDB.set(userId, new Map());
        return this.activeViewersDB.get(userId);
    }

    registerRoutes(router, isAuthenticated, requirePermission) {
        const controller = new ViewersController(this.context);
        
        router.use('/assets/viewers', express.static(path.join(__dirname, 'public')));
        router.get('/viewers', isAuthenticated, requirePermission('basic_features'), (req, res) => controller.renderViewersPage(req, res));
    }

    getDispatchers() {
        return {
            members: (userId, { platform, members }) => this._processMembers(userId, platform, members),
            message: (userId, msg) => {
                if (msg.author && msg.platform) this._processMembers(userId, msg.platform, [msg.author]);
            }
        };
    }

    _processMembers(userId, platform, members) {
        const viewerMap = this._getViewerMap(userId);
        const now = Date.now();
        
        members.forEach(m => viewerMap.set(`${platform}-${m.toLowerCase()}`, { name: m, platform, lastSeen: now }));
        
        const list = Array.from(viewerMap.values()).filter(v => (now - v.lastSeen) <= 5 * 60 * 1000);
        this.context.sockets.broadcastMemberList(userId, { viewers: list, count: list.length });
    }

    onUserInactive(userId) {
        this.activeViewersDB.delete(userId);
    }

    getManifest() {
        return {
            id: 'viewers', name: 'Spectateurs Actifs', icon: '👥', path: '/viewers',
            description: 'Consultez la liste centralisée des spectateurs connectés sur vos différents chats avec option de recherche instantanée.',
            actionText: 'Consulter la liste', requiredPermission: 'basic_features',
            category: 'Outils en direct', order: 2
        };
    }
}
module.exports = ViewersPlugin;
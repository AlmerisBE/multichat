const BasePlugin = require('../../core/plugins/BasePlugin');
const DashboardController = require('./classes/DashboardController');
const express = require('express');
const path = require('path');
const HtmlRenderer = require('../../core/utils/HtmlRenderer');

class DashboardPlugin extends BasePlugin {
    constructor(context) {
        super(context);
        this.stateCache = new Map();

        // 1. Interception de la liste des spectateurs par plateforme (ON GARDE UNIQUEMENT ÇA)
        this.context.eventBus.on('memberListUpdate', ({ userId, payload }) => {
            this._initCache(userId);
            const cache = this.stateCache.get(userId);
            cache.viewers[payload.platform] = payload.members.map(name => ({
                name, platform: payload.platform, lastSeen: Date.now()
            }));
        });
    }

    _initCache(userId) {
        if (!this.stateCache.has(userId)) {
            this.stateCache.set(userId, { viewers: {} }); // Le tableau 'chat: []' a disparu
        }
    }

    // ⚡ À l'ouverture de la page Régie, on envoie le cache accumulé
    registerSocket(socket, userId) {
        if (this.stateCache.has(userId)) {
            socket.emit('dashboard-restore', this.stateCache.get(userId));
        }
    }

    onUserInactive(userId) {
        this.stateCache.delete(userId);
    }

    registerRoutes(router, isAuthenticated, requirePermission) {
        const controller = new DashboardController(this.context);
        router.use('/assets/dashboard', express.static(path.join(__dirname, 'public')));
        router.get('/dashboard', isAuthenticated, requirePermission('basic_features'), (req, res) => controller.renderDashboardPage(req, res));
    }

    getManifest() {
        return {
            id: 'dashboard', name: 'Régie Complète', icon: '🎛️', path: '/dashboard',
            description: 'Vue globale de production : Chat, Activité, Spectateurs et Performances en temps réel.',
            actionText: 'dashboard.action_btn', requiredPermission: 'basic_features',
            category: 'Outils en direct', categoryOrder: 1, order: 0
        };
    }
}

module.exports = DashboardPlugin;
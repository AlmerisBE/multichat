const BasePlugin = require('../../core/plugins/BasePlugin');
const express = require('express');
const path = require('path');
const requirePermission = require('../../core/auth/rbac'); // ⚡ NOUVEAU

class ChatPlugin extends BasePlugin {
    constructor(context) {
        super(context);
        this.context.eventBus.on('chatMessage', ({ userId, msg }) => {
            this.context.sockets.broadcastMessage(userId, msg);
        });
    }
    
    registerRoutes(router, isAuthenticated) {
        router.use('/assets/chat', express.static(path.join(__dirname, 'public')));
        // Protection de la route
        router.get('/chat', isAuthenticated, requirePermission('basic_features'), (req, res) => res.sendFile(path.join(__dirname, 'public/chat.html')));
    }

    getDispatchers() {
        return {
            message: (userId, msg) => this.context.sockets.broadcastMessage(userId, msg)
        };
    }

    getManifest() {
        return {
            id: 'chat', name: 'Chat Combiné', icon: '💬', path: '/chat',
            description: 'Visualisez en temps réel les discussions fusionnées de Twitch et YouTube live avec distinction visuelle des plateformes.',
            actionText: 'Ouvrir le flux', requiredPermission: 'basic_features',
            category: 'Outils en direct', order: 1
        };
    }
}
module.exports = ChatPlugin;
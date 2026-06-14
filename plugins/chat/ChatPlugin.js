const BasePlugin = require('../../core/plugins/BasePlugin');
const ChatController = require('./classes/ChatController');
const express = require('express');
const path = require('path');

class ChatPlugin extends BasePlugin {
    constructor(context) {
        super(context);
        this.context.eventBus.on('chatMessage', ({ userId, msg }) => {
            this.context.sockets.broadcastMessage(userId, msg);
        });
    }
    
    registerRoutes(router, isAuthenticated, requirePermission) {
        const chatController = new ChatController(this.context);

        router.use('/assets/chat', express.static(path.join(__dirname, 'public')));
        router.get('/chat', isAuthenticated, requirePermission('basic_features'), (req, res) => res.sendFile(path.join(__dirname, 'public/chat.html')));
        
        // Délégation au contrôleur métier
        router.post('/api/chat/send', isAuthenticated, requirePermission('basic_features'), express.json(), (req, res) => chatController.sendMessage(req, res));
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
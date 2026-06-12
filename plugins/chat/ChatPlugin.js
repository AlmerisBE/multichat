const BasePlugin = require('../../core/plugins/BasePlugin');
const express = require('express');
const path = require('path');

class ChatPlugin extends BasePlugin {
    constructor(context) {
        super(context);
        this.context.eventBus.on('chatMessage', ({ userId, msg }) => {
            this.context.sockets.broadcastMessage(userId, msg);
        });
    }
    
    registerRoutes(router, isAuthenticated) {
        // ⚡ Montage du sous-dossier public du plugin
        router.use('/assets/chat', express.static(path.join(__dirname, 'public')));
        
        router.get('/chat', isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, 'public/chat.html')));
    }

    getDispatchers() {
        return {
            message: (userId, msg) => this.context.sockets.broadcastMessage(userId, msg)
        };
    }

    getManifest() {
        return {
            id: 'chat',
            name: 'Chat Combiné',
            icon: '💬',
            path: '/chat',
            description: 'Visualisez en temps réel les discussions fusionnées de Twitch et YouTube live avec distinction visuelle des plateformes.',
            actionText: 'Ouvrir le flux'
        };
    }
}
module.exports = ChatPlugin;
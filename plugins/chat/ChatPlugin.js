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
}
module.exports = ChatPlugin;
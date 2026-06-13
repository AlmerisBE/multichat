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
    
    registerRoutes(router, isAuthenticated, requirePermission) {
        router.use('/assets/chat', express.static(path.join(__dirname, 'public')));
        
        router.get('/chat', isAuthenticated, requirePermission('basic_features'), (req, res) => res.sendFile(path.join(__dirname, 'public/chat.html')));
        
        router.post('/api/chat/send', isAuthenticated, requirePermission('basic_features'), express.json(), async (req, res) => {
            try {
                const { text, platforms } = req.body;
                const userId = req.session.userId;
                
                if (!text || !platforms || !Array.isArray(platforms)) {
                    return res.status(400).json({ error: "Payload invalide." });
                }

                let sentCount = 0;
                for (const plat of platforms) {
                    const instance = this.context.platforms.getPlatformInstance(userId, plat);
                    if (instance) {
                        const success = await instance.sendMessage(text);
                        if (success) sentCount++;
                    }
                }
                res.json({ success: true, sentCount });
            } catch (e) {
                res.status(500).json({ error: e.message });
            }
        });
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
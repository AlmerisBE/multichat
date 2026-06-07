const BasePlugin = require('../../core/BasePlugin');
const express = require('express');
const path = require('path');

class UsersPlugin extends BasePlugin {
    constructor(context) {
        super(context);
        this.activeViewersDB = new Map(); 
    }

    _getUserMap(userId) {
        if (!this.activeViewersDB.has(userId)) this.activeViewersDB.set(userId, new Map());
        return this.activeViewersDB.get(userId);
    }

    registerRoutes(router, isAuthenticated) {
        router.use('/assets/users', express.static(path.join(__dirname, 'public')));
        router.get('/users', isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, 'public/users.html')));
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
        const userMap = this._getUserMap(userId);
        const now = Date.now();
        members.forEach(m => userMap.set(`${platform}-${m.toLowerCase()}`, { name: m, platform, lastSeen: now }));
        
        const list = Array.from(userMap.values()).filter(v => (now - v.lastSeen) <= 5 * 60 * 1000);
        this.context.sockets.broadcastMemberList(userId, { viewers: list, count: list.length });
    }

    onUserInactive(userId) {
        this.activeViewersDB.delete(userId);
    }
}
module.exports = UsersPlugin;
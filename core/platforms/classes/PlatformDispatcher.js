class PlatformDispatcher {
    constructor(manager) {
        this.manager = manager;
    }

    handleForceDisconnect(name, userId) {
        const userMap = this.manager.userPlatforms.get(userId);
        if (userMap && userMap.has(name)) {
            userMap.get(name).destroy(); 
            userMap.delete(name);
        }
        this.manager.context?.onAirManager?.setPlatformLiveState?.(userId, name, false);
    }

    async handleOAuthSuccess(name, userId) {
        const userMap = this.manager.userPlatforms.get(userId);
        if (userMap && userMap.has(name)) {
            const userInst = userMap.get(name);
            const hasCreds = await userInst.loadUserCredentials(userId);
            userInst._hasCredentials = Boolean(hasCreds);
            userInst._liveEnabled = Boolean(hasCreds);
            userInst.disconnect();

            const shouldConnectLive = !this.manager.liveConnectedUsers || this.manager.liveConnectedUsers.has(userId);
            if (hasCreds && shouldConnectLive) {
                userInst.connect();
                userInst._liveConnected = true;
                if (this.manager.context?.onAirManager?.getState?.(userId) && userInst.config?.dependsOnAir && typeof userInst.onAirWakeUp === 'function') {
                    userInst.onAirWakeUp();
                }
            }
        } else {
            this.manager.initializeUserSession(userId);
        }
    }
}

module.exports = PlatformDispatcher;
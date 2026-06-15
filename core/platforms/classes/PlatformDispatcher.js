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
    }

    async handleOAuthSuccess(name, userId) {
        const userMap = this.manager.userPlatforms.get(userId);
        if (userMap && userMap.has(name)) {
            const userInst = userMap.get(name);
            await userInst.loadUserCredentials(userId);
            userInst.disconnect();
            userInst.connect();
        } else {
            this.manager.initializeUserSession(userId);
        }
    }
}

module.exports = PlatformDispatcher;
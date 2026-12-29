const Logger = require('../../../core/utils/Logger');
const AnalyticsRepository = require('./AnalyticsRepository');

class AnalyticsDispatcher {
    constructor(context) {
        this.context = context;
        this.sessions = new Map();
        // ⚡ Instanciation
        this.analyticsRepo = new AnalyticsRepository(context.db);
    }

    async handleOnAirStatusChanged(userId, online) {
        if (online) await this._startSession(userId);
        else await this._stopSession(userId);
    }

    handleChatMessage(userId, msg) {
        const session = this.sessions.get(userId);
        if (session && msg.platform && msg.author) {
            const authorLower = msg.author.toLowerCase();
            const isIgnored = session.ignoredBotsSet
                ? session.ignoredBotsSet.has(authorLower)
                : Boolean(session.ignoredBots && session.ignoredBots.includes(authorLower));

            if (isIgnored) {
                session.ignoredMessagesCount[msg.platform] = (session.ignoredMessagesCount[msg.platform] || 0) + 1;
                if (!session.ignoredUsers[msg.platform]) session.ignoredUsers[msg.platform] = new Set();
                session.ignoredUsers[msg.platform].add(authorLower);
            } else {
                session.messagesCount[msg.platform] = (session.messagesCount[msg.platform] || 0) + 1;
                if (!session.activeUsers[msg.platform]) session.activeUsers[msg.platform] = new Set();
                session.activeUsers[msg.platform].add(authorLower);
            }
        }
    }

    handleMediaPlayed(userId, platform) {
        const session = this.sessions.get(userId);
        if (session && platform) {
            session.mediaPlayedCount[platform] = (session.mediaPlayedCount[platform] || 0) + 1;
        }
    }

    async _startSession(userId) {
        if (this.sessions.has(userId)) return;
        try {
            // ⚡ Appels au Repository
            const sessionId = await this.analyticsRepo.startStreamSession(userId);
            const ignoredBots = await this.analyticsRepo.getUserBots(userId);

            Logger.info(`[ANALYTICS] 📊 Nouvelle session (ID: ${sessionId}). Bots filtrés : ${ignoredBots.length}`);
            const intervalId = setInterval(() => this._collectMetricsTick(userId, sessionId), 5 * 60 * 1000);
            const initialTimeoutId = setTimeout(() => this._collectMetricsTick(userId, sessionId), 30000);
            const ignoredBotsSet = new Set(ignoredBots.map((b) => String(b).toLowerCase()));

            this.sessions.set(userId, {
                sessionId, intervalId, initialTimeoutId,
                messagesCount: {}, mediaPlayedCount: {}, activeUsers: {},
                ignoredMessagesCount: {}, ignoredUsers: {}, ignoredBots, ignoredBotsSet
            });
        } catch (err) { Logger.error("[ANALYTICS] Erreur au démarrage :", err.message); }
    }

    async _stopSession(userId) {
        const session = this.sessions.get(userId);
        if (!session) return;
        clearInterval(session.intervalId);
        if (session.initialTimeoutId) clearTimeout(session.initialTimeoutId);
        try {
            // ⚡ Appel au Repository
            await this.analyticsRepo.endStreamSession(session.sessionId);
            Logger.info(`[ANALYTICS] 🛑 Session de collecte ${session.sessionId} clôturée.`);
        } catch (err) { Logger.error("[ANALYTICS] Erreur lors de la clôture :", err.message); }
        this.sessions.delete(userId);
    }

    async _collectMetricsTick(userId, sessionId) {
        const session = this.sessions.get(userId);
        if (!session) return;

        const messagesCount = { ...session.messagesCount };
        const mediaPlayedCount = { ...session.mediaPlayedCount };
        const ignoredMessagesCount = { ...session.ignoredMessagesCount };

        const activeUsers = {};
        for (const [plat, set] of Object.entries(session.activeUsers)) { activeUsers[plat] = set.size; }

        const ignoredUsers = {};
        for (const [plat, set] of Object.entries(session.ignoredUsers)) { ignoredUsers[plat] = set.size; }

        session.messagesCount = {}; session.mediaPlayedCount = {}; session.activeUsers = {};
        session.ignoredMessagesCount = {}; session.ignoredUsers = {};

        let totalLiveViewers = 0;
        let combinedGameName = "Just Chatting";
        const externalMetrics = await this.context.platforms.getMetrics(userId);
        const allPlatforms = new Set([...Object.keys(messagesCount), ...Object.keys(ignoredMessagesCount), ...Object.keys(externalMetrics)]);

        const writeTasks = [];
        for (const platformName of allPlatforms) {
            const ext = externalMetrics[platformName] || { viewers: 0, gameName: null };
            const msgs = messagesCount[platformName] || 0;
            const media = mediaPlayedCount[platformName] || 0;
            const chatters = activeUsers[platformName] || 0;
            const iMsgs = ignoredMessagesCount[platformName] || 0;
            const iChatters = ignoredUsers[platformName] || 0;

            totalLiveViewers += ext.viewers;
            if (ext.gameName) combinedGameName = ext.gameName;

            if (ext.viewers > 0 || msgs > 0 || media > 0 || iMsgs > 0) {
                writeTasks.push(
                    this.analyticsRepo.logStreamMetric(sessionId, platformName, ext.gameName || 'Just Chatting', ext.viewers, chatters, msgs, media, iChatters, iMsgs)
                );
            }
        }
        await Promise.all(writeTasks);

        this.context.sockets.io.to(`user_room_${userId}`).emit('stream-metrics-update', { totalViewers: totalLiveViewers, gameName: combinedGameName });
    }
}

module.exports = AnalyticsDispatcher;
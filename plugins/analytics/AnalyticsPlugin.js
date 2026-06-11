const BasePlugin = require('../../core/plugins/BasePlugin');
const axios = require('axios');
const { google } = require('googleapis');
const Logger = require('../../core/utils/Logger');

class AnalyticsPlugin extends BasePlugin {
    constructor(context) {
        super(context);
        this.sessions = new Map(); // Stockage de l'état analytique par utilisateur

        // 🟢 ÉCOUTEUR 1 : Cycle de vie du Stream
        this.context.eventBus.on('onAirStatusChanged', async ({ userId, online }) => {
            if (online) this._startSession(userId);
            else this._stopSession(userId);
        });

        // 💬 ÉCOUTEUR 2 : Compteur de vélocité et d'engagement
        this.context.eventBus.on('chatMessage', ({ userId, msg }) => {
            const session = this.sessions.get(userId);
            if (session) {
                session.messagesCount++;
                if (msg.author) session.activeUsers.add(msg.author);
            }
        });
    }

    async _startSession(userId) {
        if (this.sessions.has(userId)) return;

        try {
            const sessionId = await this.context.db.startStreamSession(userId);
            Logger.info(`[ANALYTICS] 📊 Nouvelle session de collecte initiée (ID: ${sessionId})`);

            // Horloge de la collecte (Toutes les 5 minutes)
            const intervalId = setInterval(() => this._collectMetricsTick(userId, sessionId), 5 * 60 * 1000);
            
            this.sessions.set(userId, { 
                sessionId, 
                intervalId, 
                messagesCount: 0, 
                activeUsers: new Set() // Un Set garantit qu'un utilisateur n'est compté qu'une fois même s'il parle 100 fois
            });

            // On lance un premier sondage rapide après 30 secondes (Le temps que les API captent le direct)
            setTimeout(() => this._collectMetricsTick(userId, sessionId), 30000);

        } catch (err) {
            Logger.error("[ANALYTICS] Erreur au démarrage de la session :", err.message);
        }
    }

    async _stopSession(userId) {
        const session = this.sessions.get(userId);
        if (!session) return;

        clearInterval(session.intervalId);
        try {
            await this.context.db.endStreamSession(session.sessionId);
            Logger.info(`[ANALYTICS] 🛑 Session de collecte ${session.sessionId} clôturée.`);
        } catch (err) {
            Logger.error("[ANALYTICS] Erreur lors de la clôture de session :", err.message);
        }

        this.sessions.delete(userId);
    }

    /**
     * Exécuté toutes les 5 minutes : Interroge les API externes, sauvegarde en BDD et met à jour l'UI
     * @private
     */
    async _collectMetricsTick(userId, sessionId) {
        const session = this.sessions.get(userId);
        if (!session) return;

        // 1. Capture instantanée de l'activité locale des 5 dernières minutes, puis remise à zéro
        const currentMessagesCount = session.messagesCount;
        const currentActiveChatters = session.activeUsers.size;
        
        session.messagesCount = 0;
        session.activeUsers.clear();

        let totalLiveViewers = 0;
        let combinedGameName = "Just Chatting";

        // 2. Sondage API Twitch (Consomme 2 points / 5 min)
        try {
            const twTokens = await this.context.db.getTokens(userId, 'twitch');
            if (twTokens && twTokens.access_token) {
                const userRes = await axios.get('https://api.twitch.tv/helix/users', {
                    headers: { 'Authorization': `Bearer ${twTokens.access_token}`, 'Client-Id': process.env.TWITCH_CLIENT_ID }
                });
                
                const twitchUserId = userRes.data.data[0]?.id;
                if (twitchUserId) {
                    const streamRes = await axios.get(`https://api.twitch.tv/helix/streams?user_id=${twitchUserId}`, {
                        headers: { 'Authorization': `Bearer ${twTokens.access_token}`, 'Client-Id': process.env.TWITCH_CLIENT_ID }
                    });
                    
                    if (streamRes.data.data.length > 0) {
                        const stream = streamRes.data.data[0];
                        const vCount = stream.viewer_count || 0;
                        totalLiveViewers += vCount;
                        combinedGameName = stream.game_name || combinedGameName;

                        await this.context.db.logStreamMetric(sessionId, 'twitch', combinedGameName, vCount, currentActiveChatters, currentMessagesCount);
                    }
                }
            }
        } catch (e) {
            Logger.warn("[ANALYTICS] Échec Twitch API silencieux :", e.response?.data?.message || e.message);
        }

        // 3. Sondage API YouTube (Consomme 2 points / 5 min)
        try {
            const ytTokens = await this.context.db.getTokens(userId, 'youtube');
            if (ytTokens && ytTokens.access_token) {
                const oauth2Client = new google.auth.OAuth2(process.env.YOUTUBE_CLIENT_ID, process.env.YOUTUBE_CLIENT_SECRET);
                oauth2Client.setCredentials(ytTokens);
                const youtube = google.youtube({ version: 'v3', auth: oauth2Client });
                
                const broadcastRes = await youtube.liveBroadcasts.list({ part: 'id', broadcastStatus: 'active', broadcastType: 'all' });
                
                if (broadcastRes.data.items && broadcastRes.data.items.length > 0) {
                    const videoId = broadcastRes.data.items[0].id;
                    const videoRes = await youtube.videos.list({ part: 'liveStreamingDetails', id: videoId });
                    
                    if (videoRes.data.items && videoRes.data.items.length > 0) {
                        const vCount = parseInt(videoRes.data.items[0].liveStreamingDetails?.concurrentViewers || 0, 10);
                        totalLiveViewers += vCount;

                        await this.context.db.logStreamMetric(sessionId, 'youtube', combinedGameName, vCount, currentActiveChatters, currentMessagesCount);
                    }
                }
            }
        } catch (e) {
            Logger.warn("[ANALYTICS] Échec YouTube API silencieux :", e.message);
        }

        // 4. Émission des chiffres mis à jour vers les navigateurs du streamer
        this.context.sockets.io.to(`user_room_${userId}`).emit('stream-metrics-update', {
            totalViewers: totalLiveViewers,
            gameName: combinedGameName
        });
    }
}

module.exports = AnalyticsPlugin;
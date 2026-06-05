const axios = require('axios');
const { google } = require('googleapis');
const db = require('./DatabaseManager');

class WidgetMediaManager {
    /**
     * Interroge les API tierces (YouTube / Twitch) pour récupérer les médias d'une configuration.
     * @param {Object} config - La ligne de configuration issue de la BDD (player_configs)
     * @returns {Promise<{twitchClips: Array, youtubeVideos: Array}>}
     */
    async fetchMediaForConfig(config) {
        const userId = config.user_id;
        let twitchClips = [];
        let youtubeVideos = [];

        // 📺 RÉCUPÉRATION YOUTUBE (Playlist)
        if (config.youtube_playlist_id) {
            try {
                const ytTokens = await db.getTokens(userId, 'youtube');
                if (ytTokens) {
                    const oauth2Client = new google.auth.OAuth2(process.env.YOUTUBE_CLIENT_ID, process.env.YOUTUBE_CLIENT_SECRET);
                    oauth2Client.setCredentials(ytTokens);
                    const youtube = google.youtube({ version: 'v3', auth: oauth2Client });
                    
                    const ytRes = await youtube.playlistItems.list({
                        part: 'contentDetails',
                        playlistId: config.youtube_playlist_id,
                        maxResults: 50
                    });
                    
                    if (ytRes.data.items) {
                        youtubeVideos = ytRes.data.items.map(item => ({
                            type: 'youtube',
                            id: item.contentDetails.videoId
                        }));
                    }
                }
            } catch (e) {
                console.error("[WidgetMediaManager] Erreur YouTube :", e.message);
            }
        }

        // 👾 RÉCUPÉRATION TWITCH (Clips)
        if (config.twitch_channel) {
            try {
                const twTokens = await db.getTokens(userId, 'twitch');
                if (twTokens) {
                    // A. Obtenir l'ID numérique de la chaîne
                    const userRes = await axios.get(`https://api.twitch.tv/helix/users?login=${config.twitch_channel.toLowerCase().trim()}`, {
                        headers: {
                            'Client-ID': process.env.TWITCH_CLIENT_ID,
                            'Authorization': `Bearer ${twTokens.access_token}`
                        }
                    });
                    const broadcasterId = userRes.data.data[0]?.id;

                    // B. Obtenir les 50 clips les plus populaires
                    if (broadcasterId) {
                        const clipsRes = await axios.get(`https://api.twitch.tv/helix/clips?broadcaster_id=${broadcasterId}&first=50`, {
                            headers: {
                                'Client-ID': process.env.TWITCH_CLIENT_ID,
                                'Authorization': `Bearer ${twTokens.access_token}`
                            }
                        });
                        
                        if (clipsRes.data.data) {
                            twitchClips = clipsRes.data.data.map(clip => {
                                const thumb = clip.thumbnail_url;
                                const mp4Url = thumb.split('-preview-')[0] + '.mp4';
                                return { type: 'twitch', id: mp4Url };
                            });
                        }
                    }
                }
            } catch (e) {
                console.error("[WidgetMediaManager] Erreur Twitch :", e.message);
            }
        }

        return { twitchClips, youtubeVideos };
    }
}

// On exporte un singleton pour qu'il soit facilement utilisable sans l'instancier à chaque fois
module.exports = new WidgetMediaManager();
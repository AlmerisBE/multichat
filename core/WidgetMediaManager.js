const axios = require('axios');
const { google } = require('googleapis');
const db = require('./DatabaseManager');

class WidgetMediaManager {
    /**
     * Interroge les API tierces (YouTube / Twitch) pour récupérer les médias réels d'une configuration.
     * @param {Object} config - La ligne de configuration issue de la BDD (player_configs)
     * @returns {Promise<{twitchClips: Array, youtubeVideos: Array}>}
     */
    async fetchMediaForConfig(config) {
        const userId = config.user_id;
        let twitchClips = [];
        let youtubeVideos = [];

        // ==========================================================================
        // 📺 1. RÉCUPÉRATION YOUTUBE (Playlist)
        // ==========================================================================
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

        // ==========================================================================
        // 👾 2. RÉCUPÉRATION VRAIS CLIPS TWITCH (API Helix avec Auto-Refresh)
        // ==========================================================================
        if (config.twitch_channel) {
            let twTokens = await db.getTokens(userId, 'twitch');
            
            if (!twTokens || !twTokens.access_token) {
                console.warn(`[WidgetMediaManager] Extraction Clips annulée : Aucun token Twitch pour l'utilisateur ${userId}`);
            } else {
                const cleanChannel = config.twitch_channel.toLowerCase().trim();
                
                // Fonction interne pour tenter la requête API avec le jeton actuel
                const tryFetchClips = async (accessToken) => {
                    const userRes = await axios.get(`https://api.twitch.tv/helix/users?login=${cleanChannel}`, {
                        headers: { 'Client-ID': process.env.TWITCH_CLIENT_ID, 'Authorization': `Bearer ${accessToken}` }
                    });

                    const broadcasterId = userRes.data.data[0]?.id;
                    if (!broadcasterId) throw new Error("ID diffuseur introuvable.");

                    const clipsRes = await axios.get(`https://api.twitch.tv/helix/clips?broadcaster_id=${broadcasterId}&first=50`, {
                        headers: { 'Client-ID': process.env.TWITCH_CLIENT_ID, 'Authorization': `Bearer ${accessToken}` }
                    });
                    
                    if (clipsRes.data.data && clipsRes.data.data.length > 0) {
                        // Étape C : On récupère l'ID officiel du clip ET sa durée
                        twitchClips = clipsRes.data.data.map(clip => {
                            return { 
                                type: 'twitch', 
                                id: clip.id,
                                title: clip.title,
                                duration: clip.duration // ⚡ NOUVEAU : On récupère la durée du clip (en secondes)
                            };
                        });
                        console.log(`[WidgetMediaManager] ✅ ${twitchClips.length} vrais clips Twitch récupérés pour /${cleanChannel}`);
                    }
                };

                try {
                    // Première tentative avec le jeton actuel
                    await tryFetchClips(twTokens.access_token);
                    console.log(`[WidgetMediaManager] ✅ ${twitchClips.length} vrais clips Twitch récupérés.`);
                } catch (e) {
                    // ⚡ INTERCEPTION DE L'ERREUR 401 : Le jeton est expiré
                    if (e.response && e.response.status === 401 && twTokens.refresh_token) {
                        console.log("[WidgetMediaManager] 🔄 Jeton Twitch expiré (401). Tentative de rafraîchissement automatique...");
                        try {
                            const refreshRes = await axios.post('https://id.twitch.tv/oauth2/token', null, {
                                params: {
                                    client_id: process.env.TWITCH_CLIENT_ID,
                                    client_secret: process.env.TWITCH_CLIENT_SECRET,
                                    grant_type: 'refresh_token',
                                    refresh_token: twTokens.refresh_token
                                }
                            });
                            
                            twTokens = refreshRes.data; // Nouveaux jetons
                            await db.saveTokens(userId, 'twitch', twTokens);
                            console.log("[WidgetMediaManager] 💾 Nouveau jeton Twitch sauvegardé. Nouvelle tentative...");
                            
                            // Deuxième tentative avec le jeton tout neuf
                            await tryFetchClips(twTokens.access_token);
                            console.log(`[WidgetMediaManager] ✅ ${twitchClips.length} vrais clips Twitch récupérés après rafraîchissement.`);
                        } catch (refreshErr) {
                            console.error("[WidgetMediaManager] ❌ Échec critique du rafraîchissement Twitch :", refreshErr.response?.data || refreshErr.message);
                        }
                    } else {
                        console.error("[WidgetMediaManager] Échec de la récupération Helix Twitch :", e.response?.data || e.message);
                    }
                }
            }
        }

        return { twitchClips, youtubeVideos };
    }
}

module.exports = new WidgetMediaManager();
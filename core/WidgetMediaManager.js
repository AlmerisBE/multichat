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
        // 👾 2. RÉCUPÉRATION VRAIS CLIPS TWITCH (API Helix)
        // ==========================================================================
        if (config.twitch_channel) {
            try {
                // Récupération sécurisée des jetons d'accès OAuth du streamer de la session
                const twTokens = await db.getTokens(userId, 'twitch');
                
                if (!twTokens || !twTokens.access_token) {
                    console.warn(`[WidgetMediaManager] Extraction Clips annulée : Aucun token Twitch pour l'utilisateur ${userId}`);
                    return { twitchClips, youtubeVideos };
                }

                const cleanChannel = config.twitch_channel.toLowerCase().trim();
                
                // Étape A : Requête vers Helix pour traduire le pseudonyme en ID numérique unique
                console.log(`[WidgetMediaManager] Twitch Helix API : Résolution de l'ID pour ${cleanChannel}...`);
                const userRes = await axios.get(`https://api.twitch.tv/helix/users?login=${cleanChannel}`, {
                    headers: {
                        'Client-ID': process.env.TWITCH_CLIENT_ID,
                        'Authorization': `Bearer ${twTokens.access_token}`
                    }
                });

                const broadcasterId = userRes.data.data[0]?.id;

                if (broadcasterId) {
                    // Étape B : Requête vers Helix pour extraire les 50 clips les plus populaires de la chaîne
                    console.log(`[WidgetMediaManager] Twitch Helix API : Extraction des clips pour l'ID ${broadcasterId}...`);
                    const clipsRes = await axios.get(`https://api.twitch.tv/helix/clips?broadcaster_id=${broadcasterId}&first=50`, {
                        headers: {
                            'Client-ID': process.env.TWITCH_CLIENT_ID,
                            'Authorization': `Bearer ${twTokens.access_token}`
                        }
                    });
                    
                    if (clipsRes.data.data && clipsRes.data.data.length > 0) {
                        // Étape C : Reconstruction chirurgicale de l'URL du fichier MP4 source via la vignette
                        twitchClips = clipsRes.data.data.map(clip => {
                            const thumb = clip.thumbnail_url;
                            // Coupe la chaîne au niveau de "-preview-" pour injecter l'extension vidéo directe
                            const mp4Url = thumb.split('-preview-')[0] + '.mp4';
                            
                            return { 
                                type: 'twitch', 
                                id: mp4Url,
                                title: clip.title // Optionnel, utile si tu veux afficher le titre du clip sur OBS plus tard
                            };
                        });
                        console.log(`[WidgetMediaManager] ✅ ${twitchClips.length} vrais clips Twitch récupérés pour /${cleanChannel}`);
                    } else {
                        console.log(`[WidgetMediaManager] ⚠️ Aucun clip trouvé sur la chaîne de ${cleanChannel}.`);
                    }
                } else {
                    console.error(`[WidgetMediaManager] ❌ Impossible de trouver l'identifiant Twitch pour la chaîne : ${cleanChannel}`);
                }
            } catch (e) {
                console.error("[WidgetMediaManager] Échec critique de la récupération Helix Twitch :", e.response?.data || e.message);
            }
        }

        return { twitchClips, youtubeVideos };
    }
}

module.exports = new WidgetMediaManager();
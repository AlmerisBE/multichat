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
        // 👾 2. RÉCUPÉRATION VRAIS CLIPS TWITCH (API Helix + GQL Tokens)
        // ==========================================================================
        if (config.twitch_channel) {
            let twTokens = await db.getTokens(userId, 'twitch');
            
            if (!twTokens || !twTokens.access_token) {
                console.warn(`[WidgetMediaManager] Extraction annulée : Aucun token Twitch pour l'utilisateur ${userId}`);
            } else {
                const cleanChannel = config.twitch_channel.toLowerCase().trim();
                
                const tryFetchClips = async (accessToken) => {
                    const userRes = await axios.get(`https://api.twitch.tv/helix/users?login=${cleanChannel}`, {
                        headers: { 'Client-ID': process.env.TWITCH_CLIENT_ID, 'Authorization': `Bearer ${accessToken}` }
                    });

                    const broadcasterId = userRes.data.data[0]?.id;
                    if (!broadcasterId) throw new Error("ID diffuseur introuvable.");

                    // 1. On récupère la liste des clips (Métadonnées)
                    const clipsRes = await axios.get(`https://api.twitch.tv/helix/clips?broadcaster_id=${broadcasterId}&first=50`, {
                        headers: { 'Client-ID': process.env.TWITCH_CLIENT_ID, 'Authorization': `Bearer ${accessToken}` }
                    });
                    
                    if (clipsRes.data.data && clipsRes.data.data.length > 0) {
                        
                        // 2. On prépare une requête de groupe (Batch) pour l'API secrète GQL de Twitch
                        const gqlPayload = clipsRes.data.data.map(clip => ({
                            operationName: "VideoAccessToken_Clip",
                            variables: { slug: clip.id },
                            extensions: {
                                persistedQuery: {
                                    version: 1,
                                    // Hash constant utilisé par l'application web de Twitch pour les clips
                                    sha256Hash: "36b89d2507fce29e5ca551df756d27c1cfe079e2609642b4390aa4c35796eb11"
                                }
                            }
                        }));

                        // 3. On demande à Twitch de générer les signatures de contournement
                        const gqlRes = await axios.post('https://gql.twitch.tv/gql', gqlPayload, {
                            headers: { 'Client-ID': 'kimne78kx3ncx6brgo4mv6wki5h1ko' } // Client ID public de Twitch Web
                        });

                        // 4. On assemble l'URL finale et signée du MP4
                        twitchClips = clipsRes.data.data.map((clip, index) => {
                            const thumb = clip.thumbnail_url;
                            const mp4Base = thumb.split('-preview-')[0] + '.mp4';
                            
                            const tokenData = gqlRes.data[index]?.data?.clip?.playbackAccessToken;
                            let finalUrl = mp4Base;
                            
                            // Injection de la signature dans l'URL
                            if (tokenData && tokenData.signature && tokenData.value) {
                                finalUrl += `?sig=${tokenData.signature}&token=${encodeURIComponent(tokenData.value)}`;
                            }
                            
                            return { type: 'twitch', id: finalUrl };
                        });
                    }
                };

                try {
                    await tryFetchClips(twTokens.access_token);
                    console.log(`[WidgetMediaManager] ✅ ${twitchClips.length} clips Twitch signés récupérés.`);
                } catch (e) {
                    if (e.response && e.response.status === 401 && twTokens.refresh_token) {
                        console.log("[WidgetMediaManager] 🔄 Jeton Twitch expiré. Rafraîchissement automatique...");
                        try {
                            const refreshRes = await axios.post('https://id.twitch.tv/oauth2/token', null, {
                                params: {
                                    client_id: process.env.TWITCH_CLIENT_ID,
                                    client_secret: process.env.TWITCH_CLIENT_SECRET,
                                    grant_type: 'refresh_token',
                                    refresh_token: twTokens.refresh_token
                                }
                            });
                            twTokens = refreshRes.data;
                            await db.saveTokens(userId, 'twitch', twTokens);
                            await tryFetchClips(twTokens.access_token);
                            console.log(`[WidgetMediaManager] ✅ ${twitchClips.length} clips signés récupérés après refresh.`);
                        } catch (refreshErr) {
                            console.error("[WidgetMediaManager] ❌ Échec refresh Twitch :", refreshErr.message);
                        }
                    } else {
                        console.error("[WidgetMediaManager] Échec Twitch Helix :", e.message);
                    }
                }
            }
        }

        return { twitchClips, youtubeVideos };
    }
}

module.exports = new WidgetMediaManager();
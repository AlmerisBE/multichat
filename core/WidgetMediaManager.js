const axios = require('axios');
const { google } = require('googleapis');
const db = require('./DatabaseManager');

class WidgetMediaManager {
    async fetchMediaForConfig(config) {
        const userId = config.user_id;
        let twitchClips = [];
        let youtubeVideos = [];

        console.log(`\n[WidgetMediaManager] 🎬 Démarrage de la collecte pour la régie "${config.name}" (User: ${userId})`);

        // ==========================================================================
        // 📺 1. RÉCUPÉRATION YOUTUBE
        // ==========================================================================
        if (config.youtube_playlist_id) {
            console.log(`[WidgetMediaManager] Cible YouTube détectée : ${config.youtube_playlist_id}`);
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
                        console.log(`[WidgetMediaManager] ✅ ${youtubeVideos.length} vidéos YouTube récupérées.`);
                    }
                } else {
                    console.warn(`[WidgetMediaManager] ⚠️ Aucun jeton YouTube trouvé pour l'utilisateur ${userId}.`);
                }
            } catch (e) {
                console.error("[WidgetMediaManager] ❌ Erreur YouTube (Mauvais ID de playlist ou quota ?) :", e.message);
            }
        } else {
            console.log(`[WidgetMediaManager] ℹ️ Aucune playlist YouTube configurée pour cette régie.`);
        }

        // ==========================================================================
        // 👾 2. RÉCUPÉRATION TWITCH (GQL avec Routage vers Serveur Production)
        // ==========================================================================
        if (config.twitch_channel) {
            console.log(`[WidgetMediaManager] Cible Twitch détectée : ${config.twitch_channel}`);
            try {
                let twTokens = await db.getTokens(userId, 'twitch');
                
                if (!twTokens || !twTokens.access_token) {
                    console.warn(`[WidgetMediaManager] ⚠️ Aucun jeton Twitch trouvé pour l'utilisateur ${userId}.`);
                } else {
                    const cleanChannel = config.twitch_channel.toLowerCase().trim();
                    
                    const tryFetchClips = async (accessToken) => {
                        const userRes = await axios.get(`https://api.twitch.tv/helix/users?login=${cleanChannel}`, {
                            headers: { 'Client-ID': process.env.TWITCH_CLIENT_ID, 'Authorization': `Bearer ${accessToken}` }
                        });

                        const broadcasterId = userRes.data.data[0]?.id;
                        if (!broadcasterId) throw new Error("ID diffuseur introuvable (La chaîne n'existe pas ?).");

                        const clipsRes = await axios.get(`https://api.twitch.tv/helix/clips?broadcaster_id=${broadcasterId}&first=50`, {
                            headers: { 'Client-ID': process.env.TWITCH_CLIENT_ID, 'Authorization': `Bearer ${accessToken}` }
                        });
                        
                        if (clipsRes.data.data && clipsRes.data.data.length > 0) {
                            try {
                                // Forger les signatures GQL
                                const gqlPayload = clipsRes.data.data.map(clip => ({
                                    operationName: "VideoAccessToken_Clip",
                                    variables: { slug: clip.id },
                                    extensions: {
                                        persistedQuery: {
                                            version: 1,
                                            sha256Hash: "36b89d2507fce29e5ca551df756d27c1cfe079e2609642b4390aa4c35796eb11"
                                        }
                                    }
                                }));

                                const gqlRes = await axios.post('https://gql.twitch.tv/gql', gqlPayload, {
                                    headers: { 'Client-ID': 'kimne78kx3ncx6brgo4mv6wki5h1ko' }
                                });

                                twitchClips = clipsRes.data.data.map((clip, index) => {
                                    const thumb = clip.thumbnail_url;
                                    
                                    // ⚡ LE CORRECTIF : Extraction du nom brut et ciblage du CDN vidéo de production
                                    const match = thumb.match(/tv\/(.+)-preview/);
                                    const filename = match ? match[1] : thumb.split('/').pop().split('-preview')[0];
                                    let finalUrl = `https://production.assets.clips.twitchcdn.net/${filename}.mp4`;
                                    
                                    const tokenData = gqlRes.data[index]?.data?.clip?.playbackAccessToken;
                                    if (tokenData && tokenData.signature && tokenData.value) {
                                        finalUrl += `?sig=${tokenData.signature}&token=${encodeURIComponent(tokenData.value)}`;
                                    }
                                    return { type: 'twitch', id: finalUrl };
                                });
                            } catch (gqlErr) {
                                console.warn("[WidgetMediaManager] ⚠️ API GQL bloquée, repli sur le CDN Production non-signé :", gqlErr.message);
                                twitchClips = clipsRes.data.data.map(clip => {
                                    const thumb = clip.thumbnail_url;
                                    const match = thumb.match(/tv\/(.+)-preview/);
                                    const filename = match ? match[1] : thumb.split('/').pop().split('-preview')[0];
                                    return { type: 'twitch', id: `https://production.assets.clips.twitchcdn.net/${filename}.mp4` };
                                });
                            }
                        }
                    };

                    try {
                        await tryFetchClips(twTokens.access_token);
                        console.log(`[WidgetMediaManager] ✅ ${twitchClips.length} clips Twitch préparés.`);
                    } catch (e) {
                        if (e.response && e.response.status === 401 && twTokens.refresh_token) {
                            console.log("[WidgetMediaManager] 🔄 Jeton Twitch expiré. Rafraîchissement automatique...");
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
                        } else {
                            throw e; 
                        }
                    }
                }
            } catch (e) {
                console.error("[WidgetMediaManager] ❌ Échec critique Twitch :", e.response?.data || e.message);
            }
        } else {
            console.log(`[WidgetMediaManager] ℹ️ Aucune chaîne Twitch configurée pour cette régie.`);
        }

        return { twitchClips, youtubeVideos };
    }
}

module.exports = new WidgetMediaManager();
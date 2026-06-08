const BasePlugin = require('../../core/plugins/BasePlugin');
const express = require('express');
const path = require('path');
const axios = require('axios');
const { google } = require('googleapis');

class PlayerPlugin extends BasePlugin {
    registerRoutes(router, isAuthenticated) {
        router.use('/assets/player', express.static(path.join(__dirname, 'public')));
        
        // --- API Admin & Vue ---
        router.get('/player-admin', isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, 'public/player-admin.html')));
        router.get('/api/players', isAuthenticated, async (req, res) => res.json(await this.context.db.getPlayerConfigsByUser(req.session.userId)));
        router.post('/api/players', isAuthenticated, async (req, res) => {
            try { res.json({ success: true, ...await this.context.db.createPlayerConfig(req.session.userId, req.body.name, req.body.twitchChannel, req.body.youtubePlaylistId) }); }
            catch (err) { res.status(err.message.includes('UNIQUE') ? 400 : 500).json({ error: err.message }); }
        });
        router.delete('/api/players/:id', isAuthenticated, async (req, res) => {
            await this.context.db.deletePlayerConfig(req.session.userId, req.params.id);
            res.json({ success: true });
        });

        // --- OBS Public Routes ---
        router.get('/widget/player/:uuid', async (req, res) => {
            const config = await this.context.db.getPlayerConfigByUuid(req.params.uuid);
            if (!config) return res.status(404).send("Invalide.");
            res.sendFile(path.join(__dirname, 'public/player.html'));
        });

        router.get('/api/widget/media/:uuid', async (req, res) => {
            const config = await this.context.db.getPlayerConfigByUuid(req.params.uuid);
            if (!config) return res.status(404).json({ error: "Invalide" });
            res.json(await this._fetchMedia(config));
        });
    }

    async _fetchMedia(config) {
        const userId = config.user_id;
        let twitchClips = [], youtubeVideos = [];

        // YouTube
        if (config.youtube_playlist_id) {
            const ytTokens = await this.context.db.getTokens(userId, 'youtube');
            if (ytTokens) {
                const oauth2Client = new google.auth.OAuth2(process.env.YOUTUBE_CLIENT_ID, process.env.YOUTUBE_CLIENT_SECRET);
                oauth2Client.setCredentials(ytTokens);
                try {
                    const ytRes = await google.youtube({ version: 'v3', auth: oauth2Client }).playlistItems.list({
                        part: 'contentDetails', playlistId: config.youtube_playlist_id, maxResults: 50
                    });
                    if (ytRes.data.items) youtubeVideos = ytRes.data.items.map(i => ({ type: 'youtube', id: i.contentDetails.videoId }));
                } catch (e) {
                    console.error("[PlayerFeature] Erreur YouTube:", e.message);
                }
            }
        }

        // Twitch (API Helix Standard avec Auto-Refresh)
        if (config.twitch_channel) {
            let twTokens = await this.context.db.getTokens(userId, 'twitch');
            
            const fetchTwitchClips = async (retry = true) => {
                if (!twTokens || !twTokens.access_token) return;
                
                try {
                    const userRes = await axios.get(`https://api.twitch.tv/helix/users?login=${config.twitch_channel.trim()}`, {
                        headers: { 'Client-ID': process.env.TWITCH_CLIENT_ID, 'Authorization': `Bearer ${twTokens.access_token}` }
                    });
                    
                    const broadcasterId = userRes.data.data[0]?.id;
                    if (!broadcasterId) return;

                    // On demande 30 clips maximum pour rester sous la limite GQL (qui est de 35)
                    const clipsRes = await axios.get(`https://api.twitch.tv/helix/clips?broadcaster_id=${broadcasterId}&first=30`, {
                        headers: { 'Client-ID': process.env.TWITCH_CLIENT_ID, 'Authorization': `Bearer ${twTokens.access_token}` }
                    });
                    
                    if (clipsRes.data.data) {
                        let gqlRes = null;
                        
                        try {
                            const gqlPayload = clipsRes.data.data.map(c => ({
                                operationName: "VideoAccessToken_Clip", variables: { slug: c.id },
                                extensions: { persistedQuery: { version: 1, sha256Hash: "36b89d2507fce29e5ca551df756d27c1cfe079e2609642b4390aa4c35796eb11" } }
                            }));
                            
                            // Ajout du Device-ID pour parfaire le camouflage
                            gqlRes = await axios.post('https://gql.twitch.tv/gql', gqlPayload, { 
                                headers: { 
                                    'Client-ID': 'kimne78kx3ncx6brgo4mv6wki5h1ko',
                                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                                    'Origin': 'https://www.twitch.tv',
                                    'Referer': 'https://www.twitch.tv/',
                                    'Device-ID': 'focal-almeris-player'
                                } 
                            });
                        } catch (gqlError) {
                            console.warn("[PlayerFeature] Avertissement GQL (Signature non obtenue) :", gqlError.message);
                        }
                        
                        // ⚡ 2. Construction propre de la liste pour le Front-end
                        twitchClips = clipsRes.data.data.map((c, i) => {
                            let mp4Url = "";
                            let fallbackUrl = "";

                            const tk = gqlRes && gqlRes.data[i]?.data?.clip?.playbackAccessToken;

                            if (tk && tk.signature && tk.value) {
                                try {
                                    // ⚡ LA RÉVÉLATION : Le token cache la véritable URL du serveur vidéo CloudFront !
                                    const tokenData = JSON.parse(tk.value);
                                    
                                    if (tokenData.clip_uri) {
                                        // 🟢 Nouveau format (VAP) : L'URL est directement fournie par Twitch
                                        const baseUrl = tokenData.clip_uri;
                                        mp4Url = `${baseUrl}?sig=${tk.signature}&token=${encodeURIComponent(tk.value)}`;
                                        
                                        // Préparation du fallback 720p (au cas où le 1080p n'est pas dispo)
                                        fallbackUrl = mp4Url.replace('1080/index.mp4', '720/index.mp4');
                                    } else {
                                        // 🟠 Ancien format classique (Legacy)
                                        const baseUrl = c.thumbnail_url.split('-preview-')[0] + '.mp4';
                                        mp4Url = `${baseUrl}?sig=${tk.signature}&token=${encodeURIComponent(tk.value)}`;
                                        fallbackUrl = mp4Url;
                                    }
                                } catch (err) {
                                    console.error("[PlayerFeature] Erreur de parsing du token Twitch :", err.message);
                                }
                            } else {
                                // 🔴 En cas d'échec GQL, on tente une ancienne méthode en désespoir de cause
                                mp4Url = c.thumbnail_url.split('-preview-')[0] + '.mp4';
                                fallbackUrl = mp4Url;
                            }

                            return {
                                type: 'twitch',
                                id: mp4Url,
                                fallback_id: fallbackUrl,
                                duration: c.duration
                            };
                        });
                    }
                } catch(e) { 
                    // ⚡ SURVIE HELIX : Si l'API officielle Twitch renvoie 401 (Expiré)
                    if (e.response && e.response.status === 401 && retry && twTokens.refresh_token) {
                        console.log(`[PlayerFeature] Jeton Twitch expiré pour la régie OBS. Rafraîchissement d'urgence...`);
                        
                        const twitchMaster = this.context.platforms.masterInstances.get('twitch');
                        if (twitchMaster && twitchMaster.oauthManager) {
                            const isRefreshed = await twitchMaster.oauthManager.refreshAccessToken(userId, twTokens.refresh_token);
                            
                            if (isRefreshed) {
                                twTokens = await this.context.db.getTokens(userId, 'twitch');
                                return await fetchTwitchClips(false); 
                            }
                        }
                    } else {
                        console.error("[PlayerFeature] Erreur Twitch définitive:", e.message); 
                    }
                }
            };

            await fetchTwitchClips();
        }
        
        return { twitchClips, youtubeVideos };
    }
}
module.exports = PlayerPlugin;
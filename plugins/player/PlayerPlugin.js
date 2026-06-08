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

                    const clipsRes = await axios.get(`https://api.twitch.tv/helix/clips?broadcaster_id=${broadcasterId}&first=50`, {
                        headers: { 'Client-ID': process.env.TWITCH_CLIENT_ID, 'Authorization': `Bearer ${twTokens.access_token}` }
                    });
                    
                    if (clipsRes.data.data) {
                        twitchClips = clipsRes.data.data.map(c => ({
                            type: 'twitch',
                            id: c.id,
                            thumbnail_url: c.thumbnail_url,
                            duration: c.duration
                        }));
                    }
                } catch(e) { 
                    // ⚡ SURVIE : Si Twitch renvoie 401 (Expiré) et qu'on a le droit de réessayer
                    if (e.response && e.response.status === 401 && retry && twTokens.refresh_token) {
                        console.log(`[PlayerFeature] Jeton Twitch expiré pour la régie OBS. Rafraîchissement d'urgence...`);
                        
                        // On emprunte le manager OAuth à la masterInstance Twitch
                        const twitchMaster = this.context.platforms.masterInstances.get('twitch');
                        if (twitchMaster && twitchMaster.oauthManager) {
                            const isRefreshed = await twitchMaster.oauthManager.refreshAccessToken(userId, twTokens.refresh_token);
                            
                            if (isRefreshed) {
                                // On recharge le nouveau jeton depuis la base et on relance la fonction (retry = false)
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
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
                const ytRes = await google.youtube({ version: 'v3', auth: oauth2Client }).playlistItems.list({
                    part: 'contentDetails', playlistId: config.youtube_playlist_id, maxResults: 50
                });
                if (ytRes.data.items) youtubeVideos = ytRes.data.items.map(i => ({ type: 'youtube', id: i.contentDetails.videoId }));
            }
        }

        // Twitch (GQL)
        if (config.twitch_channel) {
            let twTokens = await this.context.db.getTokens(userId, 'twitch');
            if (twTokens && twTokens.access_token) {
                try {
                    const userRes = await axios.get(`https://api.twitch.tv/helix/users?login=${config.twitch_channel.trim()}`, {
                        headers: { 'Client-ID': process.env.TWITCH_CLIENT_ID, 'Authorization': `Bearer ${twTokens.access_token}` }
                    });
                    const clipsRes = await axios.get(`https://api.twitch.tv/helix/clips?broadcaster_id=${userRes.data.data[0]?.id}&first=50`, {
                        headers: { 'Client-ID': process.env.TWITCH_CLIENT_ID, 'Authorization': `Bearer ${twTokens.access_token}` }
                    });
                    
                    if (clipsRes.data.data) {
                        try {
                            const gqlPayload = clipsRes.data.data.map(c => ({
                                operationName: "VideoAccessToken_Clip", variables: { slug: c.id },
                                extensions: { persistedQuery: { version: 1, sha256Hash: "36b89d2507fce29e5ca551df756d27c1cfe079e2609642b4390aa4c35796eb11" } }
                            }));
                            const gqlRes = await axios.post('https://gql.twitch.tv/gql', gqlPayload, { headers: { 'Client-ID': 'kimne78kx3ncx6brgo4mv6wki5h1ko' } });
                            
                            twitchClips = clipsRes.data.data.map((c, i) => {
                                const thumb = c.thumbnail_url;
                                
                                // Regex universelle pour Twitch CDN (Ancien et Nouveau format VAP)
                                // Nettoie "-preview-480x272.jpg" OU "-480x272.jpg" pour récupérer la source .mp4
                                let url = thumb.replace(/-preview-.*\.jpg$/, '.mp4').replace(/-[0-9]+x[0-9]+\.jpg$/, '.mp4');
                                
                                const tk = gqlRes.data[i]?.data?.clip?.playbackAccessToken;
                                if (tk && tk.signature) url += `?sig=${tk.signature}&token=${encodeURIComponent(tk.value)}`;
                                return { type: 'twitch', id: url };
                            });
                        } catch (e) {
                            // On applique aussi la regex de sécurité au fallback
                            twitchClips = clipsRes.data.data.map(c => ({ 
                                type: 'twitch', 
                                id: c.thumbnail_url.replace(/-preview-.*\.jpg$/, '.mp4').replace(/-[0-9]+x[0-9]+\.jpg$/, '.mp4')
                            }));
                        }
                    }
                } catch(e) { console.error("[PlayerFeature] Erreur Twitch:", e.message); }
            }
        }
        return { twitchClips, youtubeVideos };
    }
}
module.exports = PlayerPlugin;
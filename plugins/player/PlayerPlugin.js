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
        // Twitch (API Helix Standard)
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
                        // ⚡ KISS : Fini les requêtes GQL et les Regex hasardeuses. 
                        // On garde juste l'ID du clip et sa durée exacte.
                        twitchClips = clipsRes.data.data.map(c => ({
                            type: 'twitch',
                            id: c.id,          // Le slug unique du clip (ex: AwkwardMelon...)
                            duration: c.duration // Durée en secondes fournie par l'API
                        }));
                    }
                } catch(e) { console.error("[PlayerFeature] Erreur Twitch:", e.message); }
            }
        }
        return { twitchClips, youtubeVideos };
    }
}
module.exports = PlayerPlugin;
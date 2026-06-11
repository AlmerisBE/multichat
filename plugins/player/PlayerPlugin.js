const BasePlugin = require('../../core/plugins/BasePlugin');
const express = require('express');
const path = require('path');
const axios = require('axios'); // Conservé uniquement pour la requête GQL spécifique (non-API)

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

        router.post('/api/widget/track/:uuid', async (req, res) => {
            const config = await this.context.db.getPlayerConfigByUuid(req.params.uuid);
            if (config) {
                // On passe le nom de la plateforme dans le payload du Bus Global
                this.context.eventBus.emit('mediaPlayed', { 
                    userId: config.user_id, 
                    platform: req.body.platform 
                });
                res.json({ success: true });
            } else {
                res.status(404).json({ error: "Invalide" });
            }
        });
    }

    async _fetchMedia(config) {
        const userId = config.user_id;
        
        // ⚡ On s'assure que les plateformes de l'utilisateur sont allumées en RAM
        await this.context.platforms.initializeUserSession(userId);

        let twitchClips = [], youtubeVideos = [];

        // --- YOUTUBE ---
        if (config.youtube_playlist_id) {
            try {
                const ytInst = this.context.platforms.getPlatformInstance(userId, 'youtube');
                if (ytInst && ytInst.apiClient) {
                    const youtube = await ytInst.apiClient.getClient();
                    const ytRes = await youtube.playlistItems.list({
                        part: 'contentDetails', playlistId: config.youtube_playlist_id, maxResults: 50
                    });
                    if (ytRes.data.items) youtubeVideos = ytRes.data.items.map(i => ({ type: 'youtube', id: i.contentDetails.videoId }));
                }
            } catch (e) { console.error("[PlayerFeature] Erreur YouTube:", e.message); }
        }

        // --- TWITCH ---
        if (config.twitch_channel) {
            try {
                const twInst = this.context.platforms.getPlatformInstance(userId, 'twitch');
                if (twInst && twInst.apiClient) {
                    // 1. Appel via le client unifié (Gère auto-refresh)
                    const userRes = await twInst.apiClient.get('/users', { login: config.twitch_channel.trim() });
                    const broadcasterId = userRes.data.data[0]?.id;
                    
                    if (broadcasterId) {
                        const clipsRes = await twInst.apiClient.get('/clips', { broadcaster_id: broadcasterId, first: 30 });
                        
                        if (clipsRes.data.data) {
                            let gqlRes = null;
                            try {
                                // ⚡ Le GQL reste un appel axios pur car il utilise une API non-officielle sans OAuth (Client ID Web)
                                const gqlPayload = clipsRes.data.data.map(c => ({
                                    operationName: "VideoAccessToken_Clip", variables: { slug: c.id },
                                    extensions: { persistedQuery: { version: 1, sha256Hash: "36b89d2507fce29e5ca551df756d27c1cfe079e2609642b4390aa4c35796eb11" } }
                                }));
                                gqlRes = await axios.post('https://gql.twitch.tv/gql', gqlPayload, {
                                    headers: { 
                                        'Client-ID': 'kimne78kx3ncx6brgo4mv6wki5h1ko',
                                        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                                        'Origin': 'https://www.twitch.tv',
                                        'Referer': 'https://www.twitch.tv/',
                                        'Device-ID': 'focal-almeris-player'
                                    } 
                                });
                            } catch (e) { console.warn("[PlayerFeature] Avertissement GQL :", e.message); }
                        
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
                    }
                }
            } catch (e) { console.error("[PlayerFeature] Erreur Twitch:", e.message); }
        }
        
        return { twitchClips, youtubeVideos };
    }
}
module.exports = PlayerPlugin;
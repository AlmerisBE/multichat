let twitchClips = [];
let youtubeVideos = [];
let currentMedia = null;

let ytPlayer = null;
const twitchPlayer = document.getElementById('twitch-player');

// 🔍 1. EXTRAIRE L'UUID DE L'URL
const pathParts = window.location.pathname.split('/');
const playerUuid = pathParts[pathParts.length - 1];

document.addEventListener('DOMContentLoaded', loadWidgetConfiguration);

async function loadWidgetConfiguration() {
    try {
        const response = await fetch(`/api/widget/config/${playerUuid}`);
        if (!response.ok) throw new Error("Impossible de récupérer la configuration.");
        const config = await response.json();

        // 2. COLLECTE PARALLÈLE DES MÉDIAS
        const promises = [];
        if (config.twitchChannel) promises.push(fetchTwitchClips(config.twitchChannel));
        if (config.youtubePlaylistId) promises.push(fetchYouTubePlaylist(config.youtubePlaylistId));

        await Promise.all(promises);

        // 3. LANCEMENT DU LECTEUR
        if (window.YT && window.YT.Player) {
            initYouTubeEngine();
        }
    } catch (err) {
        console.error("[Focal] Erreur critique au boot :", err.message);
    }
}

// 👾 DONNÉES DE SIMULATION TEMPORAIRES
async function fetchTwitchClips(channel) {
    console.log(`[Player] Simulation clips Twitch pour : ${channel}`);
    twitchClips = [
        { type: 'twitch', id: 'https://clips-media-assets2.twitch.tv/AT-cm%7C123456789.mp4' } // Fausse URL
    ];
}

async function fetchYouTubePlaylist(playlistId) {
    console.log(`[Player] Simulation vidéos pour Playlist : ${playlistId}`);
    youtubeVideos = [
        { type: 'youtube', id: 'dQw4w9WgXcQ' }, // Vraie URL (Rickroll)
        { type: 'youtube', id: '9bZkp7q19f0' }  // Vraie URL (Gangnam Style)
    ];
}

window.onYouTubeIframeAPIReady = () => {
    if (twitchClips.length > 0 || youtubeVideos.length > 0) {
        initYouTubeEngine();
    }
};

function initYouTubeEngine() {
    if (ytPlayer) return;
    ytPlayer = new YT.Player('yt-player', {
        playerVars: {
            'origin': window.location.origin,
            'enablejsapi': 1,
            'autoplay': 1,     // ⚡ Forçage de l'autoplay pour OBS
            'controls': 0,     // ⚡ On masque la barre de progression
            'rel': 0
        },
        events: {
            'onReady': () => launchNextRandomMedia(),
            'onStateChange': (e) => {
                if (e.data === YT.PlayerState.ENDED) launchNextRandomMedia();
            },
            'onError': (e) => {
                // ⚡ CORRECTION : Si une vidéo YT est bloquée dans un pays, on zappe
                console.warn("[Focal] Erreur YouTube. Zapping...");
                setTimeout(launchNextRandomMedia, 1000);
            }
        }
    });
}

function launchNextRandomMedia() {
    const pool = [...twitchClips, ...youtubeVideos];
    if (pool.length === 0) return;

    let nextMedia = currentMedia;
    if (pool.length > 1) {
        while (nextMedia === currentMedia) {
            nextMedia = pool[Math.floor(Math.random() * pool.length)];
        }
    } else {
        nextMedia = pool[0];
    }

    currentMedia = nextMedia;
    playMedia(currentMedia);
}

function playMedia(media) {
    // ⚡ CORRECTION : On cible dynamiquement l'Iframe générée par Google
    const currentYtIframe = document.getElementById('yt-player');
    
    twitchPlayer.classList.add('hidden');
    twitchPlayer.pause();
    
    if (currentYtIframe) currentYtIframe.classList.add('hidden');
    if (ytPlayer && typeof ytPlayer.stopVideo === 'function') ytPlayer.stopVideo();

    if (media.type === 'youtube') {
        if (currentYtIframe) currentYtIframe.classList.remove('hidden');
        ytPlayer.loadVideoById(media.id);
        ytPlayer.playVideo();
    } else if (media.type === 'twitch') {
        twitchPlayer.classList.remove('hidden');
        twitchPlayer.src = media.id;
        twitchPlayer.load();
        twitchPlayer.play().catch(e => console.log("OBS en attente..."));
    }
}

// ⚡ CORRECTION : Gestion de l'erreur 404 Twitch
twitchPlayer.addEventListener('ended', () => launchNextRandomMedia());
twitchPlayer.addEventListener('error', () => {
    console.warn("[Focal] Erreur de lecture sur le clip Twitch (404). Zapping automatique...");
    setTimeout(launchNextRandomMedia, 1000);
});
let twitchClips = [];
let youtubeVideos = [];
let currentMedia = null;

let ytPlayer = null;
const twitchPlayer = document.getElementById('twitch-player');
const ytDOM = document.getElementById('yt-player');

// 🔍 1. EXTRAIRE L'UUID DE L'URL (Format : /widget/player/mon-uuid-ici)
const pathParts = window.location.pathname.split('/');
const playerUuid = pathParts[pathParts.length - 1];

document.addEventListener('DOMContentLoaded', loadWidgetConfiguration);

async function loadWidgetConfiguration() {
    try {
        const response = await fetch(`/api/widget/config/${playerUuid}`);
        if (!response.ok) throw new Error("Impossible de récupérer la configuration du widget.");
        const config = await response.json();

        // 2. COLLECTE PARALLÈLE DES MÉDIAS (Twitch et/ou YouTube)
        const promises = [];
        if (config.twitchChannel) promises.push(fetchTwitchClips(config.twitchChannel));
        if (config.youtubePlaylistId) promises.push(fetchYouTubePlaylist(config.youtubePlaylistId));

        await Promise.all(promises);

        // 3. LANCEMENT DU LECTEUR APRES INITIALISATION DE L'API YT
        if (window.YT && window.YT.Player) {
            initYouTubeEngine();
        }
    } catch (err) {
        console.error("[Focal-Player] Erreur critique au boot :", err.message);
    }
}

// 👾 RECUPERATION DES CLIPS TWITCH (Simulation ou appel direct sans SDK lourd)
async function fetchTwitchClips(channel) {
    console.log(`[Player] Recherche des clips pour la chaîne Twitch : ${channel}`);
    // Ici, tu pourras mapper l'appel à ton API Twitch Helix. En attendant, on peuple pour validation :
    twitchClips = [
        { type: 'twitch', id: 'https://clips-media-assets2.twitch.tv/AT-cm%7C123456789.mp4' },
        { type: 'twitch', id: 'https://clips-media-assets2.twitch.tv/AT-cm%7C987654321.mp4' }
    ];
}

// 📺 RECUPERATION DES VIDEOS D'UNE PLAYLIST YOUTUBE
async function fetchYouTubePlaylist(playlistId) {
    console.log(`[Player] Recherche des vidéos pour la Playlist YouTube : ${playlistId}`);
    // Ici, tu pourras utiliser l'API youtube.playlistItems.list. En attendant, simulation :
    youtubeVideos = [
        { type: 'youtube', id: 'dQw4w9WgXcQ' },
        { type: 'youtube', id: '9bZkp7q19f0' }
    ];
}

window.onYouTubeIframeAPIReady = () => {
    // Si la config a fini de charger avant l'API, on initie
    if (twitchClips.length > 0 || youtubeVideos.length > 0) {
        initYouTubeEngine();
    }
};

function initYouTubeEngine() {
    if (ytPlayer) return;
    ytPlayer = new YT.Player('yt-player', {
        playerVars: {
            'origin': window.location.origin,
            'enablejsapi': 1
        },
        events: {
            'onReady': () => launchNextRandomMedia(),
            'onStateChange': (e) => {
                if (e.data === YT.PlayerState.ENDED) launchNextRandomMedia();
            }
        }
    });
}

function launchNextRandomMedia() {
    const pool = [...twitchClips, ...youtubeVideos];
    if (pool.length === 0) {
        console.warn("[Player] Aucun média disponible dans la configuration actuelle.");
        return;
    }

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
    twitchPlayer.classList.add('hidden');
    twitchPlayer.pause();
    ytDOM.classList.add('hidden');
    if (ytPlayer && typeof ytPlayer.stopVideo === 'function') ytPlayer.stopVideo();

    if (media.type === 'youtube') {
        ytDOM.removeProperty ? ytDOM.removeProperty('display') : null;
        ytDOM.classList.remove('hidden');
        ytPlayer.loadVideoById(media.id);
        ytPlayer.playVideo();
    } else if (media.type === 'twitch') {
        twitchPlayer.classList.remove('hidden');
        twitchPlayer.src = media.id;
        twitchPlayer.load();
        twitchPlayer.play().catch(e => console.log("OBS en attente d'activation de scène"));
    }
}

twitchPlayer.addEventListener('ended', () => launchNextRandomMedia());
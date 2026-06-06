let twitchClips = [];
let youtubeVideos = [];
let currentMedia = null;

let ytPlayer = null;
const twitchPlayer = document.getElementById('twitch-player');

// 🔍 EXTRAIRE L'UUID DE L'URL
const pathParts = window.location.pathname.split('/');
const playerUuid = pathParts[pathParts.length - 1];

document.addEventListener('DOMContentLoaded', loadWidgetMedia);

async function loadWidgetMedia() {
    try {
        const response = await fetch(`/api/widget/media/${playerUuid}`);
        if (!response.ok) throw new Error("Impossible de récupérer les médias du widget.");
        
        const data = await response.json();
        twitchClips = data.twitchClips || [];
        youtubeVideos = data.youtubeVideos || [];
        
        console.log(`[Focal] Médias chargés : ${twitchClips.length} clips Twitch, ${youtubeVideos.length} vidéos YouTube.`);

        if (window.YT && window.YT.Player) {
            initYouTubeEngine();
        }
    } catch (err) {
        console.error("[Focal] Erreur critique au boot :", err.message);
    }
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
            'autoplay': 1,
            'controls': 0,
            'rel': 0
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
    const ytDOM = document.getElementById('yt-player');
    
    twitchPlayer.classList.add('hidden');
    twitchPlayer.pause();
    
    if (ytDOM) ytDOM.classList.add('hidden');
    if (ytPlayer && typeof ytPlayer.stopVideo === 'function') ytPlayer.stopVideo();

    if (media.type === 'youtube') {
        if (ytDOM) ytDOM.classList.remove('hidden');
        ytPlayer.loadVideoById(media.id);
        ytPlayer.playVideo();
    } else if (media.type === 'twitch') {
        twitchPlayer.classList.remove('hidden');
        // ⚡ Le back-end nous donne l'URL parfaitement signée !
        twitchPlayer.src = media.id;
        twitchPlayer.load();
        
        twitchPlayer.play().catch(e => {
            console.error("[Focal] Échec lecture Twitch :", e.message);
            setTimeout(launchNextRandomMedia, 2000); 
        });
    }
}

twitchPlayer.addEventListener('ended', () => launchNextRandomMedia());
twitchPlayer.addEventListener('error', () => {
    console.warn("[Focal] Erreur de chargement du clip Twitch. Zapping automatique...");
    setTimeout(launchNextRandomMedia, 1500);
});
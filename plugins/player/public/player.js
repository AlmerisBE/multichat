let twitchClips = [];
let youtubeVideos = [];
let currentMedia = null;

let ytPlayer = null;
const twitchPlayer = document.getElementById('twitch-player');
let zapWatchdog = null; // ⚡ Chronomètre centralisé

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
        playerVars: { 'origin': window.location.origin, 'enablejsapi': 1, 'autoplay': 1, 'controls': 0, 'rel': 0 },
        events: {
            'onReady': () => forceNextMedia(0),
            'onStateChange': (e) => { if (e.data === YT.PlayerState.ENDED) forceNextMedia(0); }
        }
    });
}

/**
 * ⚡ AIGUILLEUR CENTRAL : Gère le zapping avec un délai optionnel pour empêcher le gel du navigateur
 */
function forceNextMedia(delayMs = 0) {
    if (zapWatchdog) {
        clearTimeout(zapWatchdog);
        zapWatchdog = null;
    }

    if (delayMs > 0) {
        zapWatchdog = setTimeout(launchNextRandomMedia, delayMs);
    } else {
        launchNextRandomMedia();
    }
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
    twitchPlayer.removeAttribute('src');
    twitchPlayer.load(); // Vide la mémoire vidéo du navigateur
    
    if (ytDOM) ytDOM.classList.add('hidden');
    if (ytPlayer && typeof ytPlayer.stopVideo === 'function') ytPlayer.stopVideo();

    // ⚡ CHIEN DE GARDE GLOBAL : Coupe le média s'il gèle pendant sa lecture normale
    const maxDurationMs = media.duration ? (media.duration * 1000) + 5000 : 35000;
    if (zapWatchdog) clearTimeout(zapWatchdog);
    zapWatchdog = setTimeout(() => forceNextMedia(0), maxDurationMs);

    if (media.type === 'youtube') {
        if (ytDOM) ytDOM.classList.remove('hidden');
        ytPlayer.loadVideoById(media.id);
        ytPlayer.playVideo();
    } else if (media.type === 'twitch') {
        twitchPlayer.classList.remove('hidden');
        
        let mp4Url = '';
        if (media.thumbnail_url.includes('/landscape/thumb/')) {
            // Nouveau CDN Twitch VAP (Video Asset Pipeline)
            mp4Url = media.thumbnail_url.split('/thumb/')[0] + '/1080.mp4';
        } else if (media.thumbnail_url.includes('-preview-')) {
            // Ancien format classique Twitch
            mp4Url = media.thumbnail_url.split('-preview-')[0] + '.mp4';
        } else {
            // Fallback en dernier recours
            mp4Url = media.thumbnail_url;
        }

        console.log("[Focal] 🔗 Tentative de lecture Twitch MP4 :", mp4Url);
        twitchPlayer.src = mp4Url;
        
        // 🔊 FORÇAGE AUDIO NATIF
        twitchPlayer.muted = false;
        twitchPlayer.volume = 0.5;

        const playPromise = twitchPlayer.play();
        if (playPromise !== undefined) {
            playPromise.catch(e => {
                if (e.name === "AbortError") return;
                console.warn(`[Focal] Échec lecture Twitch (1080p) :`, e.message);
                
                // 🔄 FALLBACK : On tente le 720p si le 1080p n'existe pas sur le CDN
                if (mp4Url.endsWith('1080.mp4')) {
                    console.log("[Focal] 🔄 Repli automatique sur la source 720p...");
                    twitchPlayer.src = mp4Url.replace('1080.mp4', '720.mp4');
                    twitchPlayer.play().catch(() => {
                        console.error("[Focal] Échec 720p. Zapping dans 2s...");
                        forceNextMedia(2000); // ⚡ Pause vitale
                    });
                } else {
                    console.error("[Focal] Impossible de lire la source. Zapping dans 2s...");
                    forceNextMedia(2000); // ⚡ Pause vitale
                }
            });
        }
    }
}

// ⚡ Écouteurs natifs
twitchPlayer.addEventListener('ended', () => forceNextMedia(0));
twitchPlayer.addEventListener('error', () => {
    console.warn("[Focal] Erreur interne du lecteur Twitch. Zapping dans 2s...");
    forceNextMedia(2000); // ⚡ Pause vitale de 2 secondes
});
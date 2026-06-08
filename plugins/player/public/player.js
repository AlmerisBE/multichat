let twitchClips = [];
let youtubeVideos = [];
let currentMedia = null;

let ytPlayer = null;
const twitchPlayer = document.getElementById('twitch-player');
let zapWatchdog = null; // ⚡ Chronomètre de sécurité (si un media plante ou boucle)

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
            'onReady': () => launchNextRandomMedia(),
            'onStateChange': (e) => { 
                if (e.data === YT.PlayerState.ENDED) launchNextRandomMedia(); 
            }
        }
    });
}

function launchNextRandomMedia() {
    // Nettoyage du chronomètre de sécurité
    if (zapWatchdog) {
        clearTimeout(zapWatchdog);
        zapWatchdog = null;
    }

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
    
    if (ytDOM) ytDOM.classList.add('hidden');
    if (ytPlayer && typeof ytPlayer.stopVideo === 'function') ytPlayer.stopVideo();

    // ⚡ CHIEN DE GARDE (Watchdog) : Force le passage à la vidéo suivante si l'actuelle plante pendant le chargement (Durée + 5s de marge)
    const fallbackDurationMs = media.duration ? (media.duration * 1000) + 5000 : 35000;
    zapWatchdog = setTimeout(() => launchNextRandomMedia(), fallbackDurationMs);

    if (media.type === 'youtube') {
        if (ytDOM) ytDOM.classList.remove('hidden');
        ytPlayer.loadVideoById(media.id);
        ytPlayer.playVideo();
    } else if (media.type === 'twitch') {
        twitchPlayer.classList.remove('hidden');
        
        // ⚡ RÉSOLUTION MAGIQUE : Construction du lien MP4 direct sans iframe
        let mp4Url = '';
        if (media.thumbnail_url.includes('/landscape/thumb/')) {
            // Nouveau format VAP Twitch : on force le fichier source en 1080p
            mp4Url = media.thumbnail_url.split('/thumb/')[0] + '/1080.mp4';
        } else {
            // Ancien format classique
            mp4Url = media.thumbnail_url.split('-preview-')[0] + '.mp4';
        }

        console.log("[Focal] 🔗 Tentative de lecture Twitch MP4 :", mp4Url);
        twitchPlayer.src = mp4Url;
        
        // 🔊 FORÇAGE AUDIO : On s'assure que l'élément n'est pas muet pour OBS
        twitchPlayer.muted = false;
        twitchPlayer.volume = 0.5; // Ajustement du volume (50%) pour éviter d'exploser les oreilles

        const playPromise = twitchPlayer.play();
        if (playPromise !== undefined) {
            playPromise.catch(e => {
                if (e.name === "AbortError") return;
                console.warn(`[Focal] Échec lecture Twitch (1080p) :`, e.message);
                
                // 🔄 FALLBACK : Si le 1080p n'existe pas sur le CDN pour ce clip, on tente le 720p !
                if (mp4Url.endsWith('1080.mp4')) {
                    console.log("[Focal] 🔄 Repli automatique sur la source 720p...");
                    twitchPlayer.src = mp4Url.replace('1080.mp4', '720.mp4');
                    twitchPlayer.play().catch(() => launchNextRandomMedia()); // Si ça rate encore, on zappe
                } else {
                    launchNextRandomMedia();
                }
            });
        }
    }
}

// ⚡ Événements natifs de la balise vidéo (Prend le relai sur les setTimeout)
twitchPlayer.addEventListener('ended', () => launchNextRandomMedia());
twitchPlayer.addEventListener('error', () => {
    console.warn("[Focal] Erreur critique de la source vidéo. Zapping immédiat...");
    launchNextRandomMedia();
});
let twitchClips = [];
let youtubeVideos = [];
let currentMedia = null;

let ytPlayer = null;
const twitchPlayer = document.getElementById('twitch-player');
let zapTimer = null; // ⚡ Le verrou qui empêche le zapping en cascade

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
            'onStateChange': (e) => { if (e.data === YT.PlayerState.ENDED) launchNextRandomMedia(); }
        }
    });
}

function launchNextRandomMedia() {
    // ⚡ On nettoie le chronomètre précédent pour éviter les superpositions
    if (zapTimer) {
        clearTimeout(zapTimer);
        zapTimer = null;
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
    twitchPlayer.removeAttribute('src'); // On vide proprement la balise
    twitchPlayer.load();
    
    if (ytDOM) ytDOM.classList.add('hidden');
    if (ytPlayer && typeof ytPlayer.stopVideo === 'function') ytPlayer.stopVideo();

    if (media.type === 'youtube') {
        if (ytDOM) ytDOM.classList.remove('hidden');
        ytPlayer.loadVideoById(media.id);
        ytPlayer.playVideo();
    } else if (media.type === 'twitch') {
        twitchPlayer.classList.remove('hidden');
        
        console.log("[Focal] 🔗 Tentative de lecture Twitch :", media.id);
        twitchPlayer.src = media.id;
        
        const playPromise = twitchPlayer.play();
        if (playPromise !== undefined) {
            playPromise.catch(e => {
                // On ignore l'erreur "AbortError" qui est normale quand on zappe manuellement
                if (e.name === "AbortError") return; 
                
                console.error(`[Focal] Échec lecture Twitch :`, e.message);
                
                // On affiche l'URL qui a planté directement sur l'écran d'OBS
                document.body.innerHTML += `
                    <div class="error-toast" style="position:absolute; bottom:20px; left:20px; background:rgba(230,33,23,0.9); color:white; padding:15px; border-radius:8px; z-index:9999; word-break: break-all; max-width: 80%;">
                        <b>Erreur Twitch CDN</b><br>
                        <a href="${media.id}" target="_blank" style="color:#00ffcc;">${media.id}</a>
                    </div>`;

                if (!zapTimer) zapTimer = setTimeout(() => {
                    document.querySelectorAll('.error-toast').forEach(el => el.remove());
                    launchNextRandomMedia();
                }, 4000); 
            });
        }
    }
}

twitchPlayer.addEventListener('ended', () => launchNextRandomMedia());
twitchPlayer.addEventListener('error', () => {
    if (!zapTimer) {
        console.warn("[Focal] La source vidéo Twitch a été rejetée. Zapping...");
        zapTimer = setTimeout(launchNextRandomMedia, 4000);
    }
});
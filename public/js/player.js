let twitchClips = [];
let youtubeVideos = [];
let currentMedia = null;

let ytPlayer = null;
const twitchPlayer = document.getElementById('twitch-player');
const ytDOM = document.getElementById('yt-player');

// 🔍 EXTRAIRE L'UUID DE L'URL
const pathParts = window.location.pathname.split('/');
const playerUuid = pathParts[pathParts.length - 1];

// ⚡ CORRECTION : On appelle bien 'loadWidgetMedia' au chargement du DOM
document.addEventListener('DOMContentLoaded', loadWidgetMedia);

// 📥 CHARGEMENT DES VRAIS MÉDIAS DEPUIS LE SERVEUR
async function loadWidgetMedia() {
    try {
        // ⚡ CORRECTION : Appel de la route unifiée et nettoyée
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
        console.error("[Focal-Player] Erreur critique au boot :", err.message);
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

let twPlayer = null;

function launchNextRandomMedia() {
    const pool = [...twitchClips, ...youtubeVideos];
    if (pool.length === 0) {
        document.body.innerHTML = `
            <div style="color: #ff4d4d; font-family: 'Exo', sans-serif; display: flex; height: 100vh; align-items: center; justify-content: center;">
                <h2>⚠️ Aucun clip ou vidéo trouvé.</h2>
            </div>`;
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
    const ytDOM = document.getElementById('yt-player');
    const twDOM = document.getElementById('twitch-player');
    
    // 1. On masque et on coupe tout
    if (ytDOM) ytDOM.classList.add('hidden');
    if (twDOM) twDOM.classList.add('hidden');
    
    if (ytPlayer && typeof ytPlayer.stopVideo === 'function') ytPlayer.stopVideo();
    if (twPlayer && typeof twPlayer.pause === 'function') twPlayer.pause();

    // 2. Lancement selon le type
    if (media.type === 'youtube') {
        if (ytDOM) ytDOM.classList.remove('hidden');
        ytPlayer.loadVideoById(media.id);
        ytPlayer.playVideo();
        
    } else if (media.type === 'twitch') {
        if (twDOM) {
            twDOM.classList.remove('hidden');
            twDOM.innerHTML = ''; // ⚡ On purge l'ancien iframe Twitch
            
            // ⚡ Création d'un lecteur Twitch tout neuf
            twPlayer = new Twitch.Player("twitch-player", {
                width: '100%',
                height: '100%',
                clip: media.id,
                autoplay: true,
                parent: [window.location.hostname] // Autorisation de sécurité Twitch
            });

            // Quand le clip est terminé, on relance la roue
            twPlayer.addEventListener(Twitch.Player.ENDED, launchNextRandomMedia);
        }
    }
}

twitchPlayer.addEventListener('ended', () => launchNextRandomMedia());
twitchPlayer.addEventListener('error', () => {
    console.warn("[Focal] Erreur de lecture sur le clip Twitch (404). Zapping automatique...");
    setTimeout(launchNextRandomMedia, 1000);
});
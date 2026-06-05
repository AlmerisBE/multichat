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

function launchNextRandomMedia() {
    const pool = [...twitchClips, ...youtubeVideos];
    
    // ⚡ AJOUT : S'il n'y a vraiment aucun média, on affiche un message d'erreur clair sur OBS
    if (pool.length === 0) {
        console.warn("[Focal] Aucun média disponible dans cette régie.");
        document.body.innerHTML = `
            <div style="color: #ff4d4d; font-family: 'Exo', sans-serif; display: flex; height: 100vh; align-items: center; justify-content: center; background: rgba(230, 33, 23, 0.1);">
                <h2>⚠️ Aucun clip ou vidéo trouvé. Vérifiez la configuration.</h2>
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
        
        // ⚡ CORRECTION : Si la vidéo plante, on la passe au lieu de rester figé !
        twitchPlayer.play().catch(e => {
            console.error("[Focal] Échec lecture Twitch :", e.message);
            setTimeout(launchNextRandomMedia, 1500); 
        });
    }
}

// ⚡ CORRECTION : Gestion de l'erreur 404 Twitch
twitchPlayer.addEventListener('ended', () => launchNextRandomMedia());
twitchPlayer.addEventListener('error', () => {
    console.warn("[Focal] Erreur de lecture sur le clip Twitch (404). Zapping automatique...");
    setTimeout(launchNextRandomMedia, 1000);
});
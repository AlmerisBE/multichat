let twitchClips = [];
let youtubeVideos = [];
let mediaDeck = [];
let currentMedia = null;

let ytPlayer = null;
let ytReady = false;
let ytInitStarted = false;
let hasStartedPlayback = false;
let bootFallbackTimer = null;
let zapWatchdog = null;

let activeAttemptId = 0;
let trackedAttemptId = 0;
let isCleaningUpVideo = false;
let isTryingFallback = false;
let consecutiveFailures = 0;
let lastRefreshAt = 0;
let refreshInFlight = null;

const POOL_REFRESH_INTERVAL_MS = 12 * 60 * 1000;
const DEFAULT_YT_WATCHDOG_MS = 95 * 1000;

const twitchPlayer = document.getElementById('twitch-player');

const pathParts = window.location.pathname.split('/').filter(Boolean);
const playerUuid = pathParts[pathParts.length - 1];

const urlParams = new URLSearchParams(window.location.search);
const widgetKey = urlParams.get('key');
let forceMuted = urlParams.get('muted') === '1' || urlParams.get('muted') === 'true';
let targetVolume = urlParams.has('volume')
    ? Math.min(100, Math.max(0, parseInt(urlParams.get('volume'), 10) || 0))
    : 50;

function buildApiUrl(basePath) {
    return widgetKey ? `${basePath}?key=${encodeURIComponent(widgetKey)}` : basePath;
}

function applyAudioPreferences() {
    if (twitchPlayer) {
        twitchPlayer.volume = targetVolume / 100;
        if (forceMuted) twitchPlayer.muted = true;
    }
    if (ytPlayer && ytReady) {
        try {
            if (typeof ytPlayer.setVolume === 'function') ytPlayer.setVolume(targetVolume);
            if (forceMuted && typeof ytPlayer.mute === 'function') ytPlayer.mute();
            else if (!forceMuted && typeof ytPlayer.unMute === 'function') ytPlayer.unMute();
        } catch (_) {}
    }
}

window.addEventListener('message', (event) => {
    if (event.origin !== window.location.origin) return;
    if (event.data && event.data.type === 'FOCAL_PLAYER_AUDIO_UPDATE') {
        if (typeof event.data.muted === 'boolean') forceMuted = event.data.muted;
        if (typeof event.data.volume === 'number') {
            targetVolume = Math.min(100, Math.max(0, Math.round(event.data.volume)));
        }
        applyAudioPreferences();
    }
});

function shuffleArray(items) {
    const arr = [...items];
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

/**
 * Construit un paquet mélangé et équilibré entre Clips Twitch et Shorts/Vidéos YouTube
 * afin d'éviter les répétitions (A -> B -> A) et l'écrasement d'une source minoritaire.
 */
function buildBalancedDeck() {
    const tList = shuffleArray(twitchClips);
    const yList = ytReady ? shuffleArray(youtubeVideos) : [];

    if (tList.length === 0) return yList;
    if (yList.length === 0) return tList;

    const deck = [];
    const total = tList.length + yList.length;
    let tIdx = 0;
    let yIdx = 0;

    for (let step = 0; step < total; step++) {
        const tRatio = tIdx / tList.length;
        const yRatio = yIdx / yList.length;
        if (tIdx < tList.length && (yIdx >= yList.length || tRatio <= yRatio)) {
            deck.push(tList[tIdx++]);
        } else if (yIdx < yList.length) {
            deck.push(yList[yIdx++]);
        }
    }

    if (deck.length > 1 && currentMedia && deck[0].id === currentMedia.id) {
        const swapIdx = deck.findIndex((m) => m.id !== currentMedia.id);
        if (swapIdx > 0) {
            [deck[0], deck[swapIdx]] = [deck[swapIdx], deck[0]];
        }
    }

    return deck;
}

async function refreshMediaPool(isInitialBoot = false) {
    if (refreshInFlight) return refreshInFlight;

    refreshInFlight = (async () => {
        try {
            const response = await fetch(buildApiUrl(`/api/widget/media/${encodeURIComponent(playerUuid)}`));
            if (!response.ok) throw new Error(`HTTP ${response.status}`);

            const data = await response.json();
            twitchClips = Array.isArray(data.twitchClips) ? data.twitchClips : [];
            youtubeVideos = Array.isArray(data.youtubeVideos) ? data.youtubeVideos : [];
            lastRefreshAt = Date.now();
            mediaDeck = buildBalancedDeck();

            console.log(`[Focal] Médias chargés : ${twitchClips.length} clips Twitch, ${youtubeVideos.length} vidéos/Shorts YouTube.`);

            if (youtubeVideos.length > 0) {
                ensureYouTubeEngine();
            }

            if (isInitialBoot) {
                // Si seuls des clips Twitch sont configurés, démarrage immédiat sans dépendre de l'API YouTube
                if (youtubeVideos.length === 0 && twitchClips.length > 0) {
                    startPlaybackOnce();
                } else if (youtubeVideos.length > 0 && twitchClips.length > 0 && !ytReady) {
                    // Filet de sécurité : si l'API YouTube tarde (> 4s), démarre immédiatement sur Twitch
                    bootFallbackTimer = setTimeout(() => {
                        if (!hasStartedPlayback && twitchClips.length > 0) {
                            startPlaybackOnce();
                        }
                    }, 4000);
                } else if (ytReady && (twitchClips.length > 0 || youtubeVideos.length > 0)) {
                    startPlaybackOnce();
                }
            }
        } catch (err) {
            console.error("[Focal] Erreur lors du chargement des médias :", err.message);
        } finally {
            refreshInFlight = null;
        }
    })();

    return refreshInFlight;
}

function startPlaybackOnce() {
    if (hasStartedPlayback) return;
    hasStartedPlayback = true;
    if (bootFallbackTimer) {
        clearTimeout(bootFallbackTimer);
        bootFallbackTimer = null;
    }
    forceNextMedia(0);
}

window.onYouTubeIframeAPIReady = () => {
    if (youtubeVideos.length > 0) {
        ensureYouTubeEngine();
    }
};

function ensureYouTubeEngine() {
    if (ytInitStarted || ytPlayer) return;
    if (!window.YT || typeof window.YT.Player !== 'function') return;

    ytInitStarted = true;
    ytPlayer = new YT.Player('yt-player', {
        playerVars: {
            origin: window.location.origin,
            enablejsapi: 1,
            autoplay: 1,
            controls: 0,
            rel: 0,
            playsinline: 1,
            iv_load_policy: 3
        },
        events: {
            onReady: () => {
                ytReady = true;
                applyAudioPreferences();
                mediaDeck = buildBalancedDeck();
                startPlaybackOnce();
            },
            onStateChange: (e) => {
                if (e.data === YT.PlayerState.PLAYING) {
                    consecutiveFailures = 0;
                    trackMediaOnce(activeAttemptId, 'youtube');
                    // Ajuste le chien de garde sur la durée exacte rapportée par le lecteur YouTube
                    if (ytPlayer && typeof ytPlayer.getDuration === 'function') {
                        const liveDur = Number(ytPlayer.getDuration());
                        if (Number.isFinite(liveDur) && liveDur > 0) {
                            armWatchdog((liveDur * 1000) + 8000);
                        }
                    }
                } else if (e.data === YT.PlayerState.ENDED) {
                    forceNextMedia(0);
                }
            },
            onError: (e) => {
                console.warn("[Focal] Vidéo/Short YouTube indisponible ou non intégrable (code:", e.data, "). Zapping immédiat...");
                handleMediaFailure(1000);
            }
        }
    });
}

function armWatchdog(durationMs) {
    if (zapWatchdog) clearTimeout(zapWatchdog);
    zapWatchdog = setTimeout(() => forceNextMedia(0), durationMs);
}

function trackMediaOnce(attemptId, platform) {
    if (trackedAttemptId === attemptId) return;
    trackedAttemptId = attemptId;

    fetch(buildApiUrl(`/api/widget/track/${encodeURIComponent(playerUuid)}`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platform })
    }).catch(() => {});
}

function handleMediaFailure(delayMs = 2000) {
    consecutiveFailures++;
    if (consecutiveFailures >= 3 && (Date.now() - lastRefreshAt) > 30 * 1000) {
        consecutiveFailures = 0;
        refreshMediaPool(false).finally(() => forceNextMedia(delayMs));
        return;
    }
    forceNextMedia(delayMs);
}

function forceNextMedia(delayMs = 0) {
    if (zapWatchdog) {
        clearTimeout(zapWatchdog);
        zapWatchdog = null;
    }

    if (delayMs > 0) {
        zapWatchdog = setTimeout(() => { launchNextRandomMedia(); }, delayMs);
    } else {
        launchNextRandomMedia();
    }
}

async function launchNextRandomMedia() {
    const hasPlayable = twitchClips.length > 0 || (ytReady && youtubeVideos.length > 0);
    if (!hasPlayable) return;

    if (mediaDeck.length === 0) {
        mediaDeck = buildBalancedDeck();
    }
    if (mediaDeck.length === 0) return;

    let nextMedia = mediaDeck.shift();

    // Si le jeton signé d'un clip Twitch arrive à expiration (< 30s), rafraîchit le pool avant lecture
    if (nextMedia.type === 'twitch' && nextMedia.expiresAt && Date.now() >= (nextMedia.expiresAt - 30000)) {
        await refreshMediaPool(false);
        if (mediaDeck.length === 0) return;
        nextMedia = mediaDeck.shift();
    }

    currentMedia = nextMedia;
    playMedia(currentMedia);
}

function resetPlayersDOM() {
    const ytDOM = document.getElementById('yt-player');

    if (twitchPlayer) {
        isCleaningUpVideo = true;
        twitchPlayer.classList.add('hidden');
        twitchPlayer.pause();
        twitchPlayer.removeAttribute('src');
        twitchPlayer.load();
        setTimeout(() => { isCleaningUpVideo = false; }, 0);
    }

    if (ytDOM) ytDOM.classList.add('hidden');
    if (ytPlayer && ytReady && typeof ytPlayer.stopVideo === 'function') {
        try { ytPlayer.stopVideo(); } catch (_) {}
    }
}

function tryTwitchFallbackOrSkip(attemptId, media, err = null) {
    if (attemptId !== activeAttemptId) return;

    // Politique Autoplay navigateur (ex: aperçu Studio sans geste utilisateur) -> repli muet sur la même source
    if (err && err.name === 'NotAllowedError' && !twitchPlayer.muted) {
        console.warn("[Focal] Autoplay audio restreint par le navigateur : bascule automatique en mode muet.");
        twitchPlayer.muted = true;
        const retryPromise = twitchPlayer.play();
        if (retryPromise !== undefined) {
            retryPromise.catch((retryErr) => tryTwitchFallbackOrSkip(attemptId, media, retryErr));
        }
        return;
    }

    if (!isTryingFallback && media.fallback_id && media.fallback_id !== media.id) {
        isTryingFallback = true;
        if (zapWatchdog) clearTimeout(zapWatchdog);
        armWatchdog(media.duration ? (media.duration * 1000) + 8000 : 45000);

        console.log("[Focal] Repli automatique sur la source Twitch secondaire (720p/SD)...");
        twitchPlayer.src = media.fallback_id;
        const fbPromise = twitchPlayer.play();
        if (fbPromise !== undefined) {
            fbPromise.catch((fbErr) => {
                if (fbErr.name === 'AbortError' || attemptId !== activeAttemptId) return;
                if (fbErr.name === 'NotAllowedError' && !twitchPlayer.muted) {
                    twitchPlayer.muted = true;
                    twitchPlayer.play().catch(() => handleMediaFailure(2000));
                    return;
                }
                console.error("[Focal] Échec de la source secondaire Twitch. Zapping dans 2s...");
                handleMediaFailure(2000);
            });
        }
        return;
    }

    console.warn("[Focal] Source Twitch illisible. Zapping dans 2s...");
    handleMediaFailure(2000);
}

function playMedia(media) {
    activeAttemptId++;
    const attemptId = activeAttemptId;
    isTryingFallback = false;

    resetPlayersDOM();

    const ytDOM = document.getElementById('yt-player');
    const maxDurationMs = media.duration
        ? (media.duration * 1000) + 8000
        : (media.type === 'youtube' ? DEFAULT_YT_WATCHDOG_MS : 45000);
    armWatchdog(maxDurationMs);

    if (media.type === 'youtube' && ytPlayer && ytReady) {
        if (ytDOM) ytDOM.classList.remove('hidden');
        applyAudioPreferences();
        ytPlayer.loadVideoById(media.id);
        ytPlayer.playVideo();
    } else if (media.type === 'twitch' && twitchPlayer) {
        twitchPlayer.classList.remove('hidden');
        twitchPlayer.muted = forceMuted;
        twitchPlayer.volume = targetVolume / 100;
        twitchPlayer.src = media.id;

        const playPromise = twitchPlayer.play();
        if (playPromise !== undefined) {
            playPromise.catch((e) => {
                if (e.name === 'AbortError' || attemptId !== activeAttemptId) return;
                tryTwitchFallbackOrSkip(attemptId, media, e);
            });
        }
    } else {
        handleMediaFailure(1000);
    }
}

if (twitchPlayer) {
    twitchPlayer.addEventListener('playing', () => {
        consecutiveFailures = 0;
        trackMediaOnce(activeAttemptId, 'twitch');
    });

    twitchPlayer.addEventListener('ended', () => forceNextMedia(0));

    twitchPlayer.addEventListener('error', () => {
        if (isCleaningUpVideo || !currentMedia || currentMedia.type !== 'twitch') return;
        tryTwitchFallbackOrSkip(activeAttemptId, currentMedia, null);
    });
}

document.addEventListener('DOMContentLoaded', () => {
    refreshMediaPool(true);
    setInterval(() => { refreshMediaPool(false); }, POOL_REFRESH_INTERVAL_MS);
});
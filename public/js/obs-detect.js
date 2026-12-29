/**
 * Almeris Focal - Détection OBS Studio
 * S'exécute dans le <head> pour éviter les sauts d'affichage (Layout Shifts).
 */
(function() {
    // 1. Paramètre URL manuel (ex: ?obs=true)
    const urlParams = new URLSearchParams(window.location.search);
    const forceObsMode = urlParams.get('obs') === 'true';

    // 2. Signature interne du navigateur (Chromium Embedded Framework d'OBS)
    const isObsBrowser = navigator.userAgent.toLowerCase().includes('obs');

    const isObs = Boolean(isObsBrowser || forceObsMode);
    window.FOCAL_OBS_MODE = isObs;

    // 3. Bascule des classes CSS si on est dans OBS
    if (isObs) {
        document.documentElement.classList.add('obs-layout');

        if (document.body) {
            document.body.classList.add('obs-mode');
        }
        window.addEventListener('DOMContentLoaded', () => {
            if (document.body) document.body.classList.add('obs-mode');
        });
    }
})();
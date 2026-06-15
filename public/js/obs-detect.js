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

    // 3. Bascule des classes CSS si on est dans OBS
    if (isObsBrowser || forceObsMode) {
        document.documentElement.classList.add('obs-layout');
        
        // On attend que la balise <body> existe pour lui appliquer sa classe
        window.addEventListener('DOMContentLoaded', () => {
            document.body.classList.add('obs-mode');
        });
    }
})();
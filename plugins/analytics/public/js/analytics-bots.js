document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady;

    const botsForm = document.getElementById('bots-form');
    const botsInput = document.getElementById('bots-list');

    async function loadBots() {
        try {
            const res = await fetch('/api/analytics/bots');
            if (res.ok) {
                const bots = await res.json();
                botsInput.value = bots.join(', ');
            }
        } catch (e) { console.error("Erreur de chargement des bots", e); }
    }

    botsForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        
        // Traitement de la saisie (nettoyage des virgules et des espaces)
        const botsArray = botsInput.value.split(',').map(b => b.trim()).filter(b => b.length > 0);
        
        try {
            const res = await fetch('/api/analytics/bots', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ bots: botsArray })
            });
            
            if (res.ok) {
                appCore.showToast(appCore.i18n.t('global.toast_save_success'));
            } else {
                throw new Error(appCore.i18n.t('global.error'));
            }
        } catch (e) { 
            appCore.showToast(e.message, true); 
        }
    });

    loadBots();
});
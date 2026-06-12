// public/js/home.js

document.addEventListener('DOMContentLoaded', async () => {
    // ⚡ On s'assure qu'AppCore a terminé son initialisation et téléchargé le Manifeste
    await appCore.isReady;

    const grid = document.getElementById('hub-grid');
    const template = document.getElementById('hub-card-template');

    if (appCore.uiManifest && grid && template) {
        appCore.uiManifest.forEach(item => {
            // On ignore la page "Accueil" pour ne pas créer une boucle infinie de cartes
            if (item.hideCard) return; 
            
            const clone = document.importNode(template.content, true);
            const card = clone.querySelector('.hub-card');
            
            card.href = item.path;
            card.querySelector('.card-title').textContent = `${item.icon} ${item.name}`;
            card.querySelector('.card-desc').textContent = item.description;
            card.querySelector('.card-action').textContent = item.actionText;
            
            grid.appendChild(clone);
        });
    }
});
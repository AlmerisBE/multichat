class ManifestBuilder {
    constructor(context) {
        this.context = context;
    }

    /**
     * Génère et consolide le manifeste UI global (Core + Modules + Plugins)
     * @returns {Array} Le manifeste JSON prêt à être envoyé au front-end
     */
    build() {
        // Seules les routes statiques incontournables restent ici
        const uiManifest = [
            { id: 'logout', name: 'Déconnexion', icon: '🚪', path: '#', hideCard: true, category: 'Mon compte', order: 3 }
        ];

        // On récupère les manifestes des Modules ET des Plugins
        const allExtensions = [
            ...this.context.moduleManager.modules,
            ...this.context.pluginManager.plugins
        ];

        allExtensions.forEach(ext => {
            if (typeof ext.getManifest === 'function') {
                const manifest = ext.getManifest();
                if (manifest) {
                    if (Array.isArray(manifest)) uiManifest.push(...manifest);
                    else uiManifest.push(manifest);
                }
            }
        });

        return uiManifest;
    }
}

module.exports = ManifestBuilder;
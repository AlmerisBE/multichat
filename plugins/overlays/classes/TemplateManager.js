const fs = require('fs');
const path = require('path');
const Logger = require('../../../core/utils/Logger');

class TemplateManager {
    constructor() {
        this.templatesDir = path.join(__dirname, '../templates');
    }

    /**
     * Scanne le dossier des templates et retourne la liste des manifestes valides.
     * @returns {Array} Liste des modèles disponibles
     */
    getAvailableTemplates() {
        const templates = [];

        if (fs.existsSync(this.templatesDir)) {
            const folders = fs.readdirSync(this.templatesDir);

            for (const folder of folders) {
                const manifestPath = path.join(this.templatesDir, folder, 'manifest.json');

                if (fs.existsSync(manifestPath)) {
                    try {
                        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
                        manifest.folder = folder; // On garde une trace du dossier source
                        templates.push(manifest);
                    } catch (e) {
                        Logger.error(`[TemplateManager] Erreur parsing manifest dans ${folder} :`, e.message);
                    }
                }
            }
        }
        return templates;
    }
}

module.exports = TemplateManager;
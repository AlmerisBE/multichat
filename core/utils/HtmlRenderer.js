const fs = require('fs');
const Logger = require('./Logger');

class HtmlRenderer {
    /**
     * Lit un fichier HTML, injecte la version de l'application et l'envoie au client.
     * @param {Object} res - L'objet response d'Express
     * @param {string} absolutePath - Le chemin absolu vers le fichier HTML
     */
    static serve(res, absolutePath) {
        try {
            let content = fs.readFileSync(absolutePath, 'utf8');
            // Remplacement dynamique du tag de version pour contrer le cache navigateur
            content = content.replace(/\?v=APP_VERSION/g, `?v=${res.locals.appVersion || Date.now()}`);
            res.send(content);
        } catch (e) {
            Logger.error(`[HtmlRenderer] Fichier introuvable ou illisible : ${absolutePath}`, e.message);
            res.status(500).send("Erreur système de chargement de l'interface.");
        }
    }

    /**
     * Génère un middleware Express prêt à l'emploi (idéal pour le montage des routes).
     * @param {string} absolutePath - Le chemin absolu vers le fichier HTML
     */
    static generate(absolutePath) {
        return (req, res) => this.serve(res, absolutePath);
    }
}

module.exports = HtmlRenderer;
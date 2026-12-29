const fs = require('fs');
const path = require('path');

class LocaleBuilder {
    constructor(rootDir) {
        this.rootDir = rootDir;
        this.cache = new Map();
    }

    clearCache() {
        this.cache.clear();
    }

    /**
     * Fonction récursive pour une fusion profonde (Deep Merge)
     * @private
     */
    _deepMerge(target, source) {
        for (const key in source) {
            if (source[key] instanceof Object && !Array.isArray(source[key])) {
                if (!target[key]) Object.assign(target, { [key]: {} });
                this._deepMerge(target[key], source[key]);
            } else {
                Object.assign(target, { [key]: source[key] });
            }
        }
        return target;
    }

    /**
     * Lit et fusionne un fichier JSON spécifique
     * @private
     */
    _mergeFile(targetObj, filePath) {
        if (fs.existsSync(filePath)) {
            try {
                const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
                this._deepMerge(targetObj, data);
            } catch (e) {
                console.error(`[i18n] Erreur de parsing sur ${filePath}:`, e.message);
            }
        }
    }

    /**
     * Scanne un dossier (plugins, modules, etc.) pour fusionner ses traductions
     * @private
     */
    _mergeFromDirectory(targetObj, dirPath, lang) {
        if (fs.existsSync(dirPath)) {
            fs.readdirSync(dirPath).forEach(folder => {
                this._mergeFile(targetObj, path.join(dirPath, folder, 'locales', `${lang}.json`));
            });
        }
    }

    /**
     * Construit le dictionnaire complet pour une langue donnée
     * @param {string} lang - Le code langue (ex: 'fr', 'en')
     * @returns {Object} Le dictionnaire fusionné
     */
    build(lang) {
        if (this.cache.has(lang)) {
            return this.cache.get(lang);
        }

        const mergedLocales = {};

        // 1. Dictionnaire Core (Global, Nav, Home, Admin, etc.)
        this._mergeFile(mergedLocales, path.join(this.rootDir, `public/locales/${lang}.json`));

        // 2. Dictionnaires distribués
        this._mergeFromDirectory(mergedLocales, path.join(this.rootDir, 'plugins'), lang);
        this._mergeFromDirectory(mergedLocales, path.join(this.rootDir, 'platforms'), lang);
        this._mergeFromDirectory(mergedLocales, path.join(this.rootDir, 'modules'), lang);

        if (Object.keys(mergedLocales).length > 0) {
            this.cache.set(lang, mergedLocales);
        }

        return mergedLocales;
    }
}

module.exports = LocaleBuilder;
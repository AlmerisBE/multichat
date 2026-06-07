// Remplace le contenu de ton fichier log utils ou crée un nouveau fichier core/Logger.js pour remplacer les console.log

class Logger {
    /**
     * @param {string} message - Le message de log à afficher
     * @param {...any} args - Les arguments supplémentaires
     */
    static info(message, ...args) {
        console.log(`[${new Date().toISOString()}] [INFO] ${message}`, ...args);
    }

    /**
     * @param {string} message - Le message de log à afficher
     * @param {...any} args - Les arguments supplémentaires
     */
    static warn(message, ...args) {
        console.warn(`[${new Date().toISOString()}] [WARN] ${message}`, ...args);
    }

    /**
     * @param {string} message - Le message de log à afficher
     * @param {...any} args - Les arguments supplémentaires
     */
    static error(message, ...args) {
        console.error(`[${new Date().toISOString()}] [ERROR] ${message}`, ...args);
    }
}

module.exports = Logger;
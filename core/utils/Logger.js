class Logger {
    /**
     * @param {string} message - Le message de log à afficher
     * @param {...any} args - Les arguments supplémentaires
     */
    static info(message, ...args) {
        console.log(`[INFO] ${message}`, ...args);
    }

    /**
     * @param {string} message - Le message de log à afficher
     * @param {...any} args - Les arguments supplémentaires
     */
    static warn(message, ...args) {
        console.warn(`[WARN] ${message}`, ...args);
    }

    /**
     * @param {string} message - Le message de log à afficher
     * @param {...any} args - Les arguments supplémentaires
     */
    static error(message, ...args) {
        console.error(`[ERROR] ${message}`, ...args);
    }
}

module.exports = Logger;
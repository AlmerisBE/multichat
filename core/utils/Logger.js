class Logger {
    /**
     * @param {string} message - Le message de log à afficher
     * @param {...any} args - Les arguments supplémentaires
     */
    static info(message, ...args) {
        Logger.info(`[${new Date().toISOString()}] [INFO] ${message}`, ...args);
    }

    /**
     * @param {string} message - Le message de log à afficher
     * @param {...any} args - Les arguments supplémentaires
     */
    static warn(message, ...args) {
        Logger.warn(`[${new Date().toISOString()}] [WARN] ${message}`, ...args);
    }

    /**
     * @param {string} message - Le message de log à afficher
     * @param {...any} args - Les arguments supplémentaires
     */
    static error(message, ...args) {
        Logger.error(`[${new Date().toISOString()}] [ERROR] ${message}`, ...args);
    }
}

module.exports = Logger;
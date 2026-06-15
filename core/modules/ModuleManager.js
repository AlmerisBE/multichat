const fs = require('fs');
const path = require('path');
const Logger = require('../utils/Logger');

class ModuleManager {
    constructor(context) {
        this.context = context;
        this.modules = [];
        this._loadModules();
    }

    _loadModules() {
        const modulesDir = path.join(__dirname, '../../modules');
        
        // Sécurité : si le dossier n'existe pas encore, on l'ignore
        if (!fs.existsSync(modulesDir)) return;

        const folders = fs.readdirSync(modulesDir);
        
        for (const folder of folders) {
            const modulePath = path.join(modulesDir, folder);
            
            if (fs.statSync(modulePath).isDirectory()) {
                // Convention de nommage : "users" -> "UsersModule.js"
                const className = folder.charAt(0).toUpperCase() + folder.slice(1) + 'Module';
                const filePath = path.join(modulePath, `${className}.js`);

                if (fs.existsSync(filePath)) {
                    try {
                        const ModuleClass = require(filePath);
                        this.modules.push(new ModuleClass(this.context));
                        Logger.info(`[ModuleManager] 📦 Module chargé : ${className}`);
                    } catch (err) {
                        Logger.error(`[ModuleManager] ❌ Échec chargement du module ${folder} :`, err.message);
                    }
                }
            }
        }
    }

    registerRoutes(router, isAuthenticated, requirePermission) {
        this.modules.forEach(m => {
            if (typeof m.registerRoutes === 'function') {
                m.registerRoutes(router, isAuthenticated, requirePermission);
            }
        });
    }

    // ⚡ On anticipe les besoins des modules avec le cycle de vie réseau (comme pour les plugins)
    registerSocket(socket, userId) {
        this.modules.forEach(m => {
            if (typeof m.registerSocket === 'function') m.registerSocket(socket, userId);
        });
    }

    onUserActive(userId) {
        this.modules.forEach(m => {
            if (typeof m.onUserActive === 'function') m.onUserActive(userId);
        });
    }

    onUserInactive(userId) {
        this.modules.forEach(m => {
            if (typeof m.onUserInactive === 'function') m.onUserInactive(userId);
        });
    }
}

module.exports = ModuleManager;
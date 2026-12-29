require('dotenv').config();
require('./core/utils/runtime');

const config = require('./config.json');
const FocalApp = require('./core/FocalApp');
const watchdog = require('./core/utils/Watchdog');

// ⚡ Lancement de la sonde autonome
watchdog.start();

const app = new FocalApp(config);
app.start();

let isShuttingDown = false;
const gracefulShutdown = async (signal) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`[Server] Signal ${signal} reçu. Fermeture propre...`);
    await app.stop();
    process.exit(0);
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
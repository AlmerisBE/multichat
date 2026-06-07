require('dotenv').config();

// --- ENRICHISSEMENT GLOBAL DES LOGS AVEC DATE/HEURE ---
const Logger = require('./core/utils/Logger');
const originalLog = console.log;
const originalWarn = console.warn;
const originalError = console.error;

console.log = (...args) => {
    Logger.info(...args);
};
console.warn = (...args) => {
    Logger.warn(...args);
};
console.error = (...args) => {
    Logger.error(...args);
};
// --------------------------------------------------------

const config = require('./config.json');
const FocalApp = require('./core/FocalApp');

const app = new FocalApp(config);
app.start();
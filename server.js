require('dotenv').config();

// --- ENRICHISSEMENT GLOBAL DES LOGS AVEC DATE/HEURE ---
const originalLog = console.log;
const originalWarn = console.warn;
const originalError = console.error;

const getTimestamp = () => `[${new Date().toLocaleString('fr-FR')}]`;

console.log = (...args) => originalLog(getTimestamp(), ...args);
console.warn = (...args) => originalWarn(getTimestamp(), ...args);
console.error = (...args) => originalError(getTimestamp(), ...args);
// ------------------------------------------------------

const config = require('./config.json');
const FocalApp = require('./core/FocalApp');

const app = new FocalApp(config);
app.start();
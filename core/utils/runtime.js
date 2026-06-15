// --- ENRICHISSEMENT GLOBAL DES LOGS AVEC DATE/HEURE ---
const originalLog = console.log;
const originalWarn = console.warn;
const originalError = console.error;

const getTimestamp = () => `[${new Date().toLocaleString('fr-FR')}]`;

console.log = (...args) => originalLog(getTimestamp(), ...args);
console.warn = (...args) => originalWarn(getTimestamp(), ...args);
console.error = (...args) => originalError(getTimestamp(), ...args);
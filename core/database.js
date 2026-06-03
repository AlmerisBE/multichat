const sqlite3 = require('sqlite3').verbose();
const path = require('path');

// On remonte d'un niveau (..) puis on descend dans le dossier 'data'
const dbPath = path.join(__dirname, '../data/multichat.db');
const db = new sqlite3.Database(dbPath);

// Initialisation de la table des tokens
db.serialize(() => {
    db.run(`
        CREATE TABLE IF NOT EXISTS oauth_tokens (
            platform TEXT PRIMARY KEY,
            tokens_json TEXT,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    `);
});

/**
 * Sauvegarde les tokens d'une plateforme
 */
function saveTokens(platform, tokens) {
    return new Promise((resolve, reject) => {
        const query = `INSERT OR REPLACE INTO oauth_tokens (platform, tokens_json, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)`;
        db.run(query, [platform, JSON.stringify(tokens)], (err) => {
            if (err) reject(err);
            else resolve(true);
        });
    });
}

/**
 * Récupère les tokens d'une plateforme
 */
function getTokens(platform) {
    return new Promise((resolve, reject) => {
        const query = `SELECT tokens_json FROM oauth_tokens WHERE platform = ?`;
        db.get(query, [platform], (err, row) => {
            if (err) reject(err);
            else resolve(row ? JSON.parse(row.tokens_json) : null);
        });
    });
}

module.exports = { saveTokens, getTokens };
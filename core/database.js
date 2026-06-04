const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const dbPath = path.join(__dirname, '../data/multichat.db');
const db = new sqlite3.Database(dbPath);

// Initialisation des tables
db.serialize(() => {
    // Table des tokens
    db.run(`
        CREATE TABLE IF NOT EXISTS oauth_tokens (
            platform TEXT PRIMARY KEY,
            tokens_json TEXT,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    `);

    // NOUVELLE TABLE : Historique de l'activité du stream
    db.run(`
        CREATE TABLE IF NOT EXISTS stream_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            platform TEXT,
            type TEXT,          -- 'sub', 'sub_gift', 'cheer', 'redeem', 'superchat'
            username TEXT,
            detail_text TEXT,   -- Message optionnel ou détails (ex: "Niveau 3", "100 Bits")
            timestamp INTEGER
        )
    `);
});

function saveTokens(platform, tokens) {
    return new Promise((resolve, reject) => {
        const query = `INSERT OR REPLACE INTO oauth_tokens (platform, tokens_json, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)`;
        db.run(query, [platform, JSON.stringify(tokens)], (err) => {
            if (err) reject(err);
            else resolve(true);
        });
    });
}

function getTokens(platform) {
    return new Promise((resolve, reject) => {
        const query = `SELECT tokens_json FROM oauth_tokens WHERE platform = ?`;
        db.get(query, [platform], (err, row) => {
            if (err) reject(err);
            else resolve(row ? JSON.parse(row.tokens_json) : null);
        });
    });
}

/**
 * NOUVEAU : Sauvegarde un événement de flux en BDD
 */
function logStreamEvent(event) {
    return new Promise((resolve, reject) => {
        const query = `INSERT INTO stream_events (platform, type, username, detail_text, timestamp) VALUES (?, ?, ?, ?, ?)`;
        db.run(query, [event.platform, event.type, event.username, event.detail_text, event.timestamp], function(err) {
            if (err) reject(err);
            else resolve(this.lastID);
        });
    });
}

/**
 * NOUVEAU : Récupère les derniers événements (par défaut les 50 derniers)
 */
function getRecentEvents(limit = 50) {
    return new Promise((resolve, reject) => {
        const query = `SELECT * FROM stream_events ORDER BY timestamp DESC LIMIT ?`;
        db.all(query, [limit], (err, rows) => {
            if (err) reject(err);
            else resolve(rows || []);
        });
    });
}

/**
 * Purge les jetons d'une plateforme spécifique (Utile pour forcer le renouvellement OAuth)
 */
function deleteTokens(platform) {
    return new Promise((resolve, reject) => {
        // Remplacer 'db' ci-dessous par le nom exact de votre variable d'instance SQLite dans ce fichier (souvent 'db')
        db.run(`DELETE FROM oauth_tokens WHERE platform = ?`, [platform], (err) => {
            if (err) {
                console.error(`[DB] Échec de la purge des jetons pour ${platform} :`, err.message);
                reject(err);
            } else {
                console.log(`[DB] Jetons purgés avec succès pour la plateforme : ${platform}`);
                resolve();
            }
        });
    });
}

module.exports = { saveTokens, getTokens, logStreamEvent, getRecentEvents, deleteTokens };
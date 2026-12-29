const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const dbPath = path.join(__dirname, '../data/multichat.db');
const db = new sqlite3.Database(dbPath);

const action = process.argv[2]; // Capture l'argument passé en ligne de commande

// Utilitaires pour transformer les callbacks SQLite en Promesses
const runAsync = (query, params = []) => new Promise((resolve, reject) => {
    db.run(query, params, function (err) {
        if (err) reject(err);
        else resolve(this.lastID);
    });
});

const getAsync = (query, params = []) => new Promise((resolve, reject) => {
    db.get(query, params, (err, row) => {
        if (err) reject(err);
        else resolve(row || null);
    });
});

// Formatage de la date pour correspondre à l'horodatage SQLite (YYYY-MM-DD HH:MM:SS)
const toSqliteDate = (date) => date.toISOString().replace('T', ' ').substring(0, 19);

async function clearStats() {
    console.log("🧹 [1/3] Suppression des métriques...");
    await runAsync(`DELETE FROM stream_metrics_log`);
    
    console.log("🧹 [2/3] Suppression des sessions...");
    await runAsync(`DELETE FROM stream_sessions`);
    
    console.log("🧹 [3/3] Suppression de l'historique d'activité...");
    await runAsync(`DELETE FROM stream_events`);
    
    console.log("✅ Base de données purgée avec succès ! (Utilisateurs et OAuth conservés)");
}

async function seedStats() {
    console.log("🌱 Génération des fausses données en cours...");
    
    const userId = 1; // On injecte tout sur le premier utilisateur (Admin)
    const games = ["Elden Ring", "Just Chatting", "Valorant", "Cyberpunk 2077", "Minecraft"];
    const platforms = ["twitch", "youtube"];
    const eventTypes = ['sub', 'sub_gift', 'cheer', 'redeem'];

    // 1. Génération de 15 fausses sessions réparties sur les 14 derniers jours
    for (let i = 0; i < 15; i++) {
        const start = new Date();
        start.setDate(start.getDate() - Math.floor(Math.random() * 14));
        start.setHours(Math.floor(Math.random() * 10) + 10, 0, 0, 0); // Démarrage entre 10h et 20h
        
        const end = new Date(start);
        end.setHours(start.getHours() + 2 + Math.floor(Math.random() * 3)); // Durée de 2 à 4h

        const sessionId = await runAsync(
            `INSERT INTO stream_sessions (user_id, start_time, end_time) VALUES (?, ?, ?)`, 
            [userId, toSqliteDate(start), toSqliteDate(end)]
        );

        const game = games[Math.floor(Math.random() * games.length)];
        const platform = platforms[Math.floor(Math.random() * platforms.length)];
        
        // 2. Génération de relevés métriques toutes les 5 minutes pour cette session
        let currentTick = new Date(start);
        let viewers = Math.floor(Math.random() * 50) + 20; // De 20 à 70 spectateurs au début
        
        while (currentTick < end) {
            // Variation réaliste de l'audience (+/- 15 spectateurs)
            viewers = Math.max(5, viewers + (Math.floor(Math.random() * 31) - 15)); 
            
            // L'engagement est aléatoirement entre 10% et 40% de l'audience globale
            const chatters = Math.floor(viewers * (Math.random() * 0.3 + 0.1)); 
            const messages = chatters * Math.floor(Math.random() * 4); // 0 à 3 messages par chatter actif
            
            await runAsync(
                `INSERT INTO stream_metrics_log (session_id, timestamp, platform, game_name, true_viewer_count, active_chatters_count, messages_count) VALUES (?, ?, ?, ?, ?, ?, ?)`, 
                [sessionId, toSqliteDate(currentTick), platform, game, viewers, chatters, messages]
            );
            
            currentTick.setMinutes(currentTick.getMinutes() + 5); // Avance de 5 minutes
        }
    }
    console.log(`✅ 15 Sessions et leurs métriques générées.`);

    // 3. Génération de 40 faux événements pour le flux d'activité
    for (let i = 0; i < 40; i++) {
        const evDate = new Date();
        evDate.setHours(evDate.getHours() - Math.floor(Math.random() * 72)); // Répartis sur les 3 derniers jours
        
        await runAsync(
            `INSERT INTO stream_events (user_id, platform, type, username, detail_text, timestamp) VALUES (?, ?, ?, ?, ?, ?)`,
            [
                userId, 
                platforms[Math.floor(Math.random() * platforms.length)], 
                eventTypes[Math.floor(Math.random() * eventTypes.length)], 
                `GamerTest_${i}`, 
                'Action générée artificiellement', 
                evDate.getTime()
            ]
        );
    }
    console.log(`✅ 40 Événements d'activité générés.`);
}

// Routeur CLI
(async () => {
    try {
        const MigrationRunner = require('../core/database/MigrationRunner');
        const dbAdapter = { dbPath, run: runAsync, get: getAsync };

        if (action === '--clear') {
            await clearStats();
        } else if (action === '--seed') {
            await clearStats(); // On purge toujours avant de populer pour éviter l'empilement infini
            await seedStats();
        } else if (action === '--migrate-status') {
            const runner = new MigrationRunner(dbAdapter);
            const status = await runner.getStatus();
            console.log(`📊 État des migrations SQLite (${status.applied.length}/${status.total} appliquées, ${status.pending.length} en attente) :`);
            status.applied.forEach((m) => {
                const integrity = m.checksumMatch ? 'OK' : 'MODIFIÉE APRÈS APPLICATION';
                console.log(`  ✅ ${m.name} (${m.executed_at || 'date inconnue'}) [Intégrité: ${integrity}]`);
            });
            status.pending.forEach((m) => {
                console.log(`  ⏳ ${m.name} (en attente)`);
            });
        } else if (action === '--migrate') {
            const runner = new MigrationRunner(dbAdapter);
            await runner.run();
        } else {
            console.log("⚠️ Argument invalide. Utilisez '--clear', '--seed', '--migrate' ou '--migrate-status'.");
        }
    } catch (e) {
        console.error("❌ Erreur fatale :", e.message);
    } finally {
        db.close();
    }
})();
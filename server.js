require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const config = require('./config.json');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static('public'));

function dispatchMessage(msg) {
    io.emit('new-message', msg);
}

// Nouvelle fonction commune pour envoyer la liste des membres à l'interface client
function dispatchMemberList(platform, members) {
    io.emit('member-list-update', { platform, members });
}

// --- INITIALISATION DES MODULES ---
Object.keys(config.platforms).forEach(platformName => {
    const platformConfig = config.platforms[platformName];
    if (!platformConfig.enabled) return;

    try {
        const modulePlatform = require(`./platforms/${platformName}`);
        
        // 1. Initialisation du module (recherche de tokens existants)
        const hasTokens = modulePlatform.init ? modulePlatform.init(platformConfig) : true;

        if (platformConfig.useOAuth && !hasTokens) {
            // 2. Si OAuth activé mais pas de token : on crée la route de connexion
            const authUrl = modulePlatform.getAuthUrl();
            console.log(`[${platformName.toUpperCase()}] OAuth requis. URL de connexion générée.`);
            console.log(authUrl); // <-- LIGNE TEMPORAIRE
            
            // On crée dynamiquement une route sur notre serveur Express pour intercepter le retour de Google/Twitch
            app.get(`/auth/${platformName}/callback`, async (req, res) => {
                const code = req.query.code;
                const success = await modulePlatform.handleCallback(code);
                if (success) {
                    res.send("Authentification réussie ! Vous pouvez fermer cette fenêtre.");
                    modulePlatform.connect(platformConfig, dispatchMessage, dispatchMemberList);
                } else {
                    res.status(400).send("Échec de l'authentification.");
                }
            });
        } else {
            // 3. Mode classique (Anonyme actuel) ou OAuth déjà connecté
            // On passe maintenant deux callbacks : un pour les messages, un pour les membres !
            modulePlatform.connect(platformConfig, dispatchMessage, dispatchMemberList);
        }
        
    } catch (err) {
        console.error(`[Main] Erreur module ${platformName}:`, err.message);
    }
});

// Route d'envoi de message (Futur : Votre interface web appellera cette route pour envoyer un message)
app.post('/api/send', express.json(), (req, res) => {
    const { platform, text } = req.body;
    try {
        const modulePlatform = require(`./platforms/${platform}`);
        modulePlatform.sendMessage(text); // Méthode à implémenter plus tard
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

const PORT = 3000;
server.listen(PORT, () => {
    console.log(`🚀 Serveur MultiChat prêt pour l'évolution OAuth sur port ${PORT}`);
});
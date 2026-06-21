const axios = require('axios');
const cron = require('node-cron');
const crypto = require('crypto');
const Logger = require('./Logger');

class FocalWatchdog {
    constructor() {
        this.webhookUrl = process.env.DISCORD_WATCHDOG_URL;
        // Utilisez le slug d'un clip Twitch très populaire et permanent pour le test
        this.testClipSlug = "AwkwardHelplessSalamanderSwiftRage";
    }

    start() {
        if (!this.webhookUrl) {
            Logger.warn("[WATCHDOG] URL Discord manquante. Sonde désactivée.");
            return;
        }

        Logger.info("[WATCHDOG] 🐕 Sonde planifiée activée. Exécution quotidienne à 04:00 AM.");

        // Exécution tous les jours à 4h00 du matin
        cron.schedule('0 4 * * *', async () => {
            await this._testTwitchGQL();
        });
    }

    async _testTwitchGQL() {
        try {
            const gqlPayload = [{
                operationName: "VideoAccessToken_Clip",
                variables: { slug: this.testClipSlug },
                query: "query VideoAccessToken_Clip($slug: ID!) { clip(slug: $slug) { playbackAccessToken(params: { platform: \"web\", playerBackend: \"mediaplayer\", playerType: \"site\" }) { signature value } } }"
            }];

            const res = await axios.post('https://gql.twitch.tv/gql', gqlPayload, {
                headers: {
                    'Client-ID': 'kimne78kx3ncx6brgo4mv6wki5h1ko',
                    'Device-ID': crypto.randomBytes(16).toString('hex')
                }
            });

            const tk = res.data[0]?.data?.clip?.playbackAccessToken;

            if (!tk || !tk.signature || res.data[0]?.errors) {
                throw new Error("Jeton introuvable ou erreur GQL détectée. Le schéma Twitch a probablement changé.");
            }

            Logger.info("[WATCHDOG] 🟢 Test Twitch GQL réussi. L'API est stable.");

        } catch (error) {
            Logger.error("[WATCHDOG] 🔴 Test Twitch GQL échoué !", error.message);
            await this._sendDiscordAlert(`🚨 **ALERTE FOCAL : Échec GQL Twitch !**\nLa sonde automatique a détecté une anomalie lors de la génération des jetons vidéo.\n**Erreur :** \`${error.message}\`\n*Action requise : Vérifier la syntaxe de l'API GraphQL.*`);
        }
    }

    async _sendDiscordAlert(message) {
        try {
            await axios.post(this.webhookUrl, {
                username: "Focal Watchdog",
                content: message
            });
        } catch (e) {
            Logger.error("[WATCHDOG] Impossible de joindre Discord :", e.message);
        }
    }
}

module.exports = new FocalWatchdog();
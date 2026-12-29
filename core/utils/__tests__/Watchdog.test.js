const Watchdog = require('../Watchdog');
const axios = require('axios');
const cron = require('node-cron');
const Logger = require('../Logger');

// 🤫 Mock des dépendances externes
jest.mock('axios');
jest.mock('node-cron', () => ({
    schedule: jest.fn()
}));
jest.mock('../Logger', () => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn()
}));

describe('Watchdog - Sonde de résilience GQL Twitch', () => {
    const originalEnv = process.env;

    beforeEach(() => {
        jest.clearAllMocks();
        // Configuration d'un environnement de test sécurisé
        process.env = { ...originalEnv, DISCORD_WATCHDOG_URL: 'https://discord.mock/webhook' };
        Watchdog.webhookUrl = process.env.DISCORD_WATCHDOG_URL;
    });

    afterAll(() => {
        process.env = originalEnv;
    });

    describe('start() - Planification Cron', () => {
        it('devrait désactiver la sonde si aucune URL Discord n\'est configurée', () => {
            Watchdog.webhookUrl = null;
            Watchdog.start();
            expect(Logger.warn).toHaveBeenCalledWith(expect.stringContaining('Sonde désactivée'));
            expect(cron.schedule).not.toHaveBeenCalled();
        });

        it('devrait planifier la tâche à 4h00 du matin', () => {
            Watchdog.start();
            expect(Logger.info).toHaveBeenCalledWith(expect.stringContaining('Sonde planifiée activée'));
            expect(cron.schedule).toHaveBeenCalledWith('0 4 * * *', expect.any(Function));
        });
    });

    describe('_testTwitchGQL() - Tolérance aux pannes API', () => {
        it('devrait valider silencieusement lorsque l\'API Twitch répond correctement', async () => {
            // Simulation d'une réponse Twitch GQL valide avec le jeton
            axios.post.mockResolvedValueOnce({
                data: [{ data: { clip: { playbackAccessToken: { signature: 'valid_sig', value: 'valid_val' } } } }]
            });

            await Watchdog._testTwitchGQL();

            expect(Logger.info).toHaveBeenCalledWith(expect.stringContaining('Test Twitch GQL réussi'));
            // Aucune alerte Discord ne doit partir
            expect(axios.post).toHaveBeenCalledTimes(1); 
        });

        it('devrait lever une alerte (Logger.warn) SANS spammer Discord si le clip a été supprimé (Faux Positif)', async () => {
            // Simulation d'un clip introuvable (null)
            axios.post.mockResolvedValueOnce({
                data: [{ data: { clip: null } }]
            });

            await Watchdog._testTwitchGQL();

            expect(Logger.warn).toHaveBeenCalledWith(expect.stringContaining('est introuvable (supprimé ou privé)'));
            // Vérification de sécurité : le webhook ne DOIT PAS être appelé
            expect(axios.post).toHaveBeenCalledTimes(1); 
        });

        it('devrait alerter Discord (webhook) si l\'API GQL rejette la syntaxe de la requête', async () => {
            // Simulation d'un changement de grammaire chez Twitch
            axios.post.mockResolvedValueOnce({
                data: [{ errors: [{ message: 'Unknown field' }] }]
            });
            // Mock de la requête Discord qui suit
            axios.post.mockResolvedValueOnce({ status: 204 });

            await Watchdog._testTwitchGQL();

            expect(Logger.error).toHaveBeenCalledWith(expect.stringContaining('Test Twitch GQL échoué'), expect.any(String));
            expect(axios.post).toHaveBeenCalledTimes(2); // Twitch + Discord
            
            // Vérification du payload envoyé à Discord
            expect(axios.post).toHaveBeenNthCalledWith(2, process.env.DISCORD_WATCHDOG_URL, expect.objectContaining({
                username: "Focal Watchdog",
                content: expect.stringContaining('ALERTE FOCAL : Échec GQL Twitch')
            }));
        });

        it('devrait alerter Discord si le schéma du jeton vidéo (playbackAccessToken) disparaît', async () => {
            // Simulation d'une réponse valide mais tronquée de la signature
            axios.post.mockResolvedValueOnce({
                data: [{ data: { clip: { playbackAccessToken: null } } }]
            });
            axios.post.mockResolvedValueOnce({ status: 204 });

            await Watchdog._testTwitchGQL();

            expect(Logger.error).toHaveBeenCalledWith(expect.stringContaining('Test Twitch GQL échoué'), expect.any(String));
            expect(axios.post).toHaveBeenCalledTimes(2);
        });
    });
});
const TwitchApiClient = require('../TwitchApiClient');
const axios = require('axios');
const Logger = require('../../../../core/utils/Logger');

jest.mock('axios');
jest.mock('../../../../core/utils/Logger', () => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn()
}));

describe('TwitchApiClient - Tolérance aux pannes & API', () => {
    let apiClient;
    let mockOauthManager;

    beforeEach(() => {
        mockOauthManager = {
            clientId: 'MOCK_CLIENT_ID',
            tokens: { access_token: 'VALID_TOKEN', refresh_token: 'REFRESH_TOKEN' },
            loadUserCredentials: jest.fn(),
            refreshAccessToken: jest.fn()
        };

        apiClient = new TwitchApiClient(42, mockOauthManager);
        jest.clearAllMocks();
    });

    it('devrait exécuter une requête GET classique avec les bons en-têtes', async () => {
        axios.mockResolvedValue({ data: { success: true } });

        const result = await apiClient.get('/users');

        expect(axios).toHaveBeenCalledWith(expect.objectContaining({
            method: 'GET',
            url: 'https://api.twitch.tv/helix/users',
            headers: expect.objectContaining({
                'Authorization': 'Bearer VALID_TOKEN',
                'Client-ID': 'MOCK_CLIENT_ID'
            })
        }));
        expect(result.data.success).toBe(true);
    });

    it('devrait intercepter une erreur 401, rafraîchir le jeton et rejouer la requête', async () => {
        // 1. La première requête échoue avec un 401 (Jeton expiré)
        const error401 = new Error('Unauthorized');
        error401.response = { status: 401 };
        
        // Configuration de la séquence Axios : Rejet puis Succès
        axios
            .mockRejectedValueOnce(error401)
            .mockResolvedValueOnce({ data: { recovered: true } });

        // 2. Le rafraîchissement OAuth réussit et injecte un nouveau jeton
        mockOauthManager.refreshAccessToken.mockImplementation(async () => {
            mockOauthManager.tokens.access_token = 'NEW_VALID_TOKEN';
            return true;
        });

        const result = await apiClient.get('/channels');

        // Vérifications de la mécanique de résilience
        expect(mockOauthManager.refreshAccessToken).toHaveBeenCalledWith(42, 'REFRESH_TOKEN');
        expect(axios).toHaveBeenCalledTimes(2);
        
        // La seconde requête doit avoir le NOUVEAU jeton
        const secondCallConfig = axios.mock.calls[1][0];
        expect(secondCallConfig.headers['Authorization']).toBe('Bearer NEW_VALID_TOKEN');
        
        expect(result.data.recovered).toBe(true);
        expect(Logger.warn).toHaveBeenCalledWith(expect.stringContaining('Auto-rafraîchissement en cours'));
    });

    it('devrait lever une erreur si le rafraîchissement échoue', async () => {
        const error401 = new Error('Unauthorized');
        error401.response = { status: 401 };
        
        axios.mockRejectedValueOnce(error401);
        mockOauthManager.refreshAccessToken.mockResolvedValue(false); // Le refresh échoue

        await expect(apiClient.get('/streams')).rejects.toThrow('Unauthorized');
        expect(axios).toHaveBeenCalledTimes(1); // Pas de seconde tentative
    });
});
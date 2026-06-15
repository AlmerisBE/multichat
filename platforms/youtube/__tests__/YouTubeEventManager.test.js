const YouTubeEventManager = require('../events/YouTubeEventManager');
const { google } = require('googleapis');

jest.mock('../../../core/utils/Logger', () => ({
    info: jest.fn(), warn: jest.fn(), error: jest.fn()
}));

// 🛑 MOCK : On court-circuite le SDK Google API
jest.mock('googleapis', () => ({
    google: {
        youtube: jest.fn()
    }
}));

describe('YouTubeEventManager - Polling API et Décodage', () => {
    let manager;
    let mockAuth;
    let mockEmitToPlatform;
    let mockYoutubeApi;

    beforeEach(() => {
        jest.clearAllMocks();
        
        mockAuth = { 
            oauth2Client: {}, 
            tokens: { access_token: 'fake', refresh_token: 'fake' } 
        };
        mockEmitToPlatform = jest.fn();

        mockYoutubeApi = {
            liveBroadcasts: { list: jest.fn() },
            videos: { list: jest.fn() },
            liveChatMessages: { list: jest.fn() }
        };
        const mockApiClient = {
            getClient: jest.fn().mockResolvedValue(mockYoutubeApi)
        };

        // ⚡ CORRECTION : Ajout de mockApiClient en 3ème argument
        manager = new YouTubeEventManager({ enabled: true }, mockAuth, mockApiClient, mockEmitToPlatform);
    });
    
    afterEach(() => {
        if (manager) manager.disconnect();
        jest.clearAllTimers();
    });

    describe('Mécanique de démarrage', () => {
        it('devrait activer le polling (la vérification des jetons est désormais gérée par l\'ApiClient)', () => {
            jest.spyOn(manager, '_checkLiveStatus').mockImplementation(() => {});
            
            const result = manager.start();
            expect(result).toBe(true);
            expect(manager.isPollingActive).toBe(true);
        });
    });

    describe('Décodage des messages du Live Chat', () => {
        let mockYoutubeApi;

        beforeEach(() => {
            // On prépare un faux client d'API YouTube
            mockYoutubeApi = {
                liveChatMessages: { list: jest.fn() }
            };
            manager.isPollingActive = true;
        });

        it('devrait parser correctement un Super Chat et déclencher l\'événement', async () => {
            const fakeApiResponse = {
                data: {
                    pollingIntervalMillis: 5000,
                    nextPageToken: 'token123',
                    items: [{
                        snippet: {
                            publishedAt: '2099-01-01T12:00:00.000Z',
                            type: 'superChatEvent',
                            superChatDetails: {
                                amountDisplayString: '€5.00',
                                userCommentary: 'Super stream !'
                            }
                        },
                        authorDetails: {
                            displayName: 'DonateurFou',
                            isChatOwner: false
                        }
                    }]
                }
            };
            mockYoutubeApi.liveChatMessages.list.mockResolvedValue(fakeApiResponse);

            manager.lastMessageTimestamp = 0;
            manager.isPollingActive = true;
            
            // ⚡ ASTUCE : Au lieu d'essayer de dompter le setInterval de _startChatPolling,
            // on appelle _startChatPolling pour l'initialiser, et on intercepte la fermeture (callback interne).
            // Le plus simple pour un test unitaire est de simuler la réponse de l'API directement à la méthode métier.
            // Puisque la logique est enfouie dans un setInterval anonyme, nous allons la déclencher.
            
            // On capture le setTimeout d'origine
            const originalSetTimeout = global.setTimeout;
            let capturedFetchFunction = null;
            
            global.setTimeout = jest.fn((cb) => {
                capturedFetchFunction = cb; 
                return 123; // Faux ID d'intervalle
            });

            manager._startChatPolling('fakeChatId', mockYoutubeApi);
            
            // Restaure le vrai setTimeout pour ne pas casser Jest
            global.setTimeout = originalSetTimeout;

            // On exécute manuellement la fonction métier capturée
            expect(capturedFetchFunction).not.toBeNull();
            await capturedFetchFunction(); 

            // VÉRIFICATIONS
            expect(mockEmitToPlatform).toHaveBeenCalledWith('event', expect.objectContaining({
                type: 'superchat',
                username: 'DonateurFou',
                detail_text: expect.stringContaining('€5.00')
            }));

            expect(mockEmitToPlatform).toHaveBeenCalledWith('message', expect.objectContaining({
                author: 'DonateurFou',
                text: 'Super stream !',
                isHighlight: true,
                meta: { type: 'superchat', amount: '€5.00' }
            }));
        });
    });
});
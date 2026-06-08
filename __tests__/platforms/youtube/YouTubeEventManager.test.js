const YouTubeEventManager = require('../../../platforms/youtube/YouTubeEventManager');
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

    beforeEach(() => {
        jest.clearAllMocks();
        
        mockAuth = { 
            oauth2Client: {}, 
            tokens: { access_token: 'fake', refresh_token: 'fake' } 
        };
        mockEmitToPlatform = jest.fn();

        manager = new YouTubeEventManager({ enabled: true }, mockAuth, mockEmitToPlatform);
    });

    describe('Mécanique de démarrage', () => {
        it('devrait refuser de démarrer si les jetons d\'accès sont absents', () => {
            manager.auth.tokens = null;
            const result = manager.start();
            
            expect(result).toBe(false);
            expect(manager.isPollingActive).toBe(false);
        });

        it('devrait activer le polling si les jetons sont présents', () => {
            // On empêche _checkLiveStatus de s'exécuter vraiment pour ce test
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
            // On simule la réponse de l'API de Google contenant un Super Chat
            const fakeApiResponse = {
                data: {
                    pollingIntervalMillis: 5000,
                    nextPageToken: 'token123',
                    items: [{
                        snippet: {
                            publishedAt: new Date().toISOString(),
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

            // On simule manuellement l'exécution de la boucle (en injectant notre faux SDK)
            // Note : Comme la méthode est fortement imbriquée avec setTimeout, on intercepte son code asynchrone
            manager.lastMessageTimestamp = 0; // On s'assure que le message n'est pas vu comme "vieux"
            
            // Extraction délicate de la fonction asynchrone interne
            jest.useFakeTimers();
            manager._startChatPolling('fakeChatId', mockYoutubeApi);
            await Promise.resolve(); // Flush des promesses initiales
            jest.runOnlyPendingTimers(); // Déclenche le fetchMessages() interne
            await Promise.resolve(); // Flush du retour de l'API mockée

            // VÉRIFICATIONS : Ton code a-t-il bien reconnu le Super Chat ?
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
            
            jest.useRealTimers();
        });
    });
});
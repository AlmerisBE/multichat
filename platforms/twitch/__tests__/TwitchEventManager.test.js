const TwitchEventManager = require('../events/TwitchEventManager');
const tmi = require('tmi.js');

// 🛑 MOCK 1 : On remplace le vrai Logger
jest.mock('../../../core/utils/Logger', () => ({
    info: jest.fn(), warn: jest.fn(), error: jest.fn()
}));

// 🛑 MOCK 2 : On court-circuite le client IRC Twitch (tmi.js)
jest.mock('tmi.js', () => {
    const mockClient = {
        on: jest.fn(),
        connect: jest.fn().mockResolvedValue(),
        say: jest.fn().mockResolvedValue(),
        disconnect: jest.fn(),
        readyState: jest.fn().mockReturnValue('OPEN')
    };
    return { client: jest.fn(() => mockClient) };
});

// 🛑 MOCK 3 : On court-circuite le sous-module WebSocket EventSub
jest.mock('../events/TwitchEventSubManager', () => {
    return jest.fn().mockImplementation(() => ({
        connect: jest.fn(),
        disconnect: jest.fn()
    }));
});

describe('TwitchEventManager - Écoute IRC et Décodage', () => {
    let manager;
    let mockAuth;
    let mockEmitToPlatform;
    let mockConfig;

    beforeEach(() => {
        jest.clearAllMocks();
        
        mockConfig = { channelId: 'almeris', useOAuth: true };
        mockAuth = { tokens: { access_token: 'fake_token' } };
        mockEmitToPlatform = jest.fn(); // Espion pour intercepter ce que le manager renvoie à la plateforme
        
        const mockApiClient = {}; 
        
        manager = new TwitchEventManager(mockConfig, mockAuth, mockApiClient, mockEmitToPlatform);
    });

    afterEach(() => {
        if (manager) manager.stop();
    });

    describe('Démarrage et Connexion', () => {
        it('devrait se connecter au chat IRC avec authentification si OAuth est actif', () => {
            manager.start(42);

            // Vérifie que tmi.js est configuré avec ton faux jeton
            expect(tmi.client).toHaveBeenCalledWith(expect.objectContaining({
                identity: { username: 'almeris', password: 'oauth:fake_token' }
            }));
            
            // Vérifie que le sous-module EventSub est bien lancé
            expect(manager.eventSub.connect).toHaveBeenCalledWith(42, mockConfig, expect.any(Function), expect.any(Function));
        });
    });

    describe('Routage des messages du tchat IRC', () => {
        let messageHandler;

        beforeEach(() => {
            manager.start(42);
            // On extrait la fonction (callback) que ton code a accrochée à l'événement 'message' de tmi.js
            messageHandler = manager.client.on.mock.calls.find(call => call[0] === 'message')[1];
        });

        it('devrait ignorer ses propres messages (self = true)', () => {
            messageHandler('#almeris', { username: 'almeris_bot' }, 'Test', true);
            expect(mockEmitToPlatform).not.toHaveBeenCalled();
        });

        it('devrait router un message standard', () => {
            messageHandler('#almeris', { 'display-name': 'Alice', color: '#123456' }, 'Hello !', false);

            expect(mockEmitToPlatform).toHaveBeenCalledWith('members', ['Alice']);
            expect(mockEmitToPlatform).toHaveBeenCalledWith('message', { 
                author: 'Alice', 
                text: 'Hello !', 
                color: '#123456' 
            });
        });

        it('devrait identifier un message contenant des Bits (Cheer) et le mettre en avant', () => {
            messageHandler('#almeris', { 'display-name': 'Bob', bits: '100' }, 'cheer100 GG !', false);

            expect(mockEmitToPlatform).toHaveBeenCalledWith('event', { 
                type: 'cheer', 
                username: 'Bob', 
                detail_text: 'A envoyé 100 Bits !' 
            });
            
            // Vérifie le tag isHighlight ajouté par ta logique
            expect(mockEmitToPlatform).toHaveBeenCalledWith('message', expect.objectContaining({ 
                isHighlight: true,
                meta: { type: 'twitch_cheer', amount: '100 Bits' }
            }));
        });

        it('devrait identifier une récompense de points de chaîne (Redeem)', () => {
            messageHandler('#almeris', { 'display-name': 'Charlie', 'custom-reward-id': 'uuid-123' }, 'Hydrate toi !', false);

            expect(mockEmitToPlatform).toHaveBeenCalledWith('event', { 
                type: 'redeem', 
                username: 'Charlie', 
                detail_text: 'A activé une récompense : "Hydrate toi !"' 
            });
        });
    });

    describe('Actions sortantes', () => {
        it('devrait envoyer un message sur le chat si le client est ouvert', () => {
            manager.start(42);
            manager.sendChatMessage('Message système');
            
            expect(manager.client.say).toHaveBeenCalledWith('almeris', 'Message système');
        });
    });
});
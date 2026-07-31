const SocketHandler = require('../SocketHandler');
const { Server } = require('socket.io');

// 🤫 MOCK 1 : On remplace le vrai Logger pour garder une console propre
jest.mock('../../utils/Logger', () => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn()
}));

// ⚡ NOUVEAU MOCK : On empêche l'instanciation accidentelle du Singleton SQLite en arrière-plan
jest.mock('../../database/DatabaseManager', () => ({}));

// 🛑 MOCK 2 : On court-circuite totalement le moteur Socket.io
jest.mock('socket.io', () => {
    const mockIoServer = {
        use: jest.fn(),
        on: jest.fn(),
        to: jest.fn().mockReturnThis(), // Permet le chaînage : io.to().emit()
        in: jest.fn().mockReturnThis(), // Permet le chaînage : io.in().fetchSockets()
        emit: jest.fn(),
        fetchSockets: jest.fn()
    };
    return { Server: jest.fn(() => mockIoServer) };
});

describe('SocketHandler - Gestion des communications temps réel', () => {
    let socketHandler;
    let mockHttpServer;
    
    // ⚡ ISOLATION DES LOGS ASYNCHRONES POST-TESTS
    const originalLog = console.log;

    beforeAll(() => {
        // On intercepte et on étouffe silencieusement les logs asynchrones résiduels
        console.log = (...args) => {
            try { originalLog(...args); } catch (e) {}
        };
    });

    afterAll(() => {
        // Restauration propre de la console à la fin de la suite de tests
        console.log = originalLog;
    });

    beforeEach(() => {
        jest.clearAllMocks();
        mockHttpServer = {}; // Un faux serveur HTTP suffit
        socketHandler = new SocketHandler(mockHttpServer);
    });

    describe('Initialisation et Middleware', () => {
        it('devrait instancier le serveur Socket.io', () => {
            expect(Server).toHaveBeenCalledWith(mockHttpServer, { cors: { origin: '*', methods: ['GET', 'POST'] } });
            expect(socketHandler.io).toBeDefined();
        });

        it('devrait injecter le middleware de session Express', () => {
            const mockSessionMiddleware = jest.fn();
            socketHandler.init(mockSessionMiddleware, jest.fn(), jest.fn(), jest.fn(), jest.fn(), jest.fn());

            // Vérifie que io.use a bien été appelé
            expect(socketHandler.io.use).toHaveBeenCalledTimes(1);
            
            // On récupère la fonction middleware passée à io.use et on la simule
            const useCallback = socketHandler.io.use.mock.calls[0][0];
            const mockSocket = { request: {} };
            const nextMock = jest.fn();
            
            useCallback(mockSocket, nextMock);
            
            expect(mockSessionMiddleware).toHaveBeenCalledWith(mockSocket.request, {}, nextMock);
        });
    });

    describe('Gestion des Connexions / Déconnexions', () => {
        let mockSocket;
        let callbacks;

        beforeEach(() => {
            // Création d'un faux socket client
            mockSocket = {
                request: { 
                    session: { userId: 42 } // ou undefined selon le test
                },
                handshake: { 
                    query: {} // Tu peux y injecter { widgetKey: 'fake-key' } dans les tests spécifiques
                },
                join: jest.fn(),
                leave: jest.fn(),
                emit: jest.fn(),
                on: jest.fn(),
                disconnect: jest.fn()
            };

            // Nos espions pour les actions métier
            callbacks = {
                currentOnAirState: jest.fn().mockReturnValue(true),
                getRecentActivity: jest.fn().mockResolvedValue([{ type: 'sub' }]),
                onToggleRequested: jest.fn(),
                onUserActive: jest.fn(),
                onUserInactive: jest.fn()
            };

            socketHandler.init(jest.fn(), callbacks.currentOnAirState, callbacks.getRecentActivity, callbacks.onToggleRequested, callbacks.onUserActive, callbacks.onUserInactive);
        });

        it('devrait rejeter et déconnecter un socket sans session valide', async () => {
            const badSocket = { request: {}, handshake: { query: {} }, disconnect: jest.fn() }; // Pas de session !
            const connectionHandler = socketHandler.io.on.mock.calls.find(call => call[0] === 'connection')[1];

            await connectionHandler(badSocket);

            expect(badSocket.disconnect).toHaveBeenCalledWith(true);
        });

        it('devrait accepter un socket valide, rejoindre la room et envoyer l\'historique', async () => {
            // On simule qu'il n'y a que CE nouvel onglet ouvert (length === 1)
            socketHandler.io.fetchSockets.mockResolvedValue([mockSocket]);
            
            const connectionHandler = socketHandler.io.on.mock.calls.find(call => call[0] === 'connection')[1];
            await connectionHandler(mockSocket);

            // 1. Il doit rejoindre son salon personnel
            expect(mockSocket.join).toHaveBeenCalledWith('user_room_42');
            
            // 2. C'est le premier onglet, donc on réveille l'utilisateur
            expect(callbacks.onUserActive).toHaveBeenCalledWith(42);
            
            // 3. Il reçoit l'état OnAir actuel
            expect(mockSocket.emit).toHaveBeenCalledWith('onair-status-update', { isOnAir: true });
            
            // 4. Il reçoit l'historique d'activité
            expect(mockSocket.emit).toHaveBeenCalledWith('activity-history', [{ type: 'sub' }]);
        });

        it('ne devrait pas appeler onUserActive si l\'utilisateur a déjà d\'autres onglets ouverts', async () => {
            // On simule qu'il y a déjà 3 onglets ouverts
            socketHandler.io.fetchSockets.mockResolvedValue([mockSocket, mockSocket, mockSocket]);
            
            const connectionHandler = socketHandler.io.on.mock.calls.find(call => call[0] === 'connection')[1];
            await connectionHandler(mockSocket);

            // Le réveil (onUserActive) ne doit PAS être déclenché car il est déjà réveillé
            expect(callbacks.onUserActive).not.toHaveBeenCalled();
        });

        it('devrait déclencher onUserInactive lors de la déconnexion du DERNIER onglet', async () => {
            const connectionHandler = socketHandler.io.on.mock.calls.find(call => call[0] === 'connection')[1];
            await connectionHandler(mockSocket);

            // On récupère le callback associé à l'événement 'disconnect' du socket client
            const disconnectHandler = mockSocket.on.mock.calls.find(call => call[0] === 'disconnect')[1];

            // On simule qu'il ne reste plus AUCUN onglet (length === 0) après cette fermeture
            socketHandler.io.fetchSockets.mockResolvedValue([]);
            
            await disconnectHandler();

            expect(callbacks.onUserInactive).toHaveBeenCalledWith(42);
        });
    });

    describe('Dispatchers Ciblés (Broadcasting)', () => {
        it('devrait propager un message de chat à la bonne room', () => {
            const msg = { author: 'Almeris', text: 'Hello' };
            socketHandler.broadcastMessage(1, msg);

            expect(socketHandler.io.to).toHaveBeenCalledWith('user_room_1');
            expect(socketHandler.io.emit).toHaveBeenCalledWith('chat-message', msg);
        });

        it('devrait propager un changement de statut OnAir à la bonne room', () => {
            socketHandler.broadcastOnAirState(2, false);

            expect(socketHandler.io.to).toHaveBeenCalledWith('user_room_2');
            expect(socketHandler.io.emit).toHaveBeenCalledWith('onair-status-update', { isOnAir: false });
        });
    });
});
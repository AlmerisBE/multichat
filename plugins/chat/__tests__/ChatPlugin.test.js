const ChatPlugin = require('../ChatPlugin');
const EventBus = require('../../../core/events/EventBus');

describe('ChatPlugin - Routage des messages de chat', () => {
    let plugin;
    let mockContext;
    let mockRouter;

    beforeEach(() => {
        mockContext = {
            eventBus: new EventBus(),
            sockets: { broadcastMessage: jest.fn() }
        };
        
        mockRouter = { use: jest.fn(), get: jest.fn() };
        plugin = new ChatPlugin(mockContext);
    });

    it('devrait enregistrer les routes Express (Fichiers statiques et HTML)', () => {
        const mockIsAuth = jest.fn();
        const mockRequirePermission = jest.fn(() => jest.fn()); // ⚡ NOUVEAU : Mock du validateur
        
        plugin.registerRoutes(mockRouter, mockIsAuth, mockRequirePermission);

        expect(mockRouter.use).toHaveBeenCalledWith('/assets/chat', expect.any(Function));
        
        expect(mockRouter.get).toHaveBeenCalledWith('/chat', mockIsAuth, expect.any(Function), expect.any(Function));
    });

    it('devrait intercepter un message sur l\'EventBus et le propager via Sockets', () => {
        const payload = { userId: 1, msg: { author: 'Almeris', text: 'Hello !' } };
        
        // Simulation d'une émission par Twitch/YouTube sur le Bus Global
        mockContext.eventBus.emit('chatMessage', payload);

        expect(mockContext.sockets.broadcastMessage).toHaveBeenCalledWith(1, payload.msg);
    });

    it('devrait fournir un dispatcher direct fonctionnel', () => {
        const dispatchers = plugin.getDispatchers();
        expect(typeof dispatchers.message).toBe('function');

        dispatchers.message(42, { text: 'Direct Dispatch' });
        expect(mockContext.sockets.broadcastMessage).toHaveBeenCalledWith(42, { text: 'Direct Dispatch' });
    });
});
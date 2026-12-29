const ChatPlugin = require('../ChatPlugin');
const EventBus = require('../../../core/events/EventBus');

describe('ChatPlugin - Routage des messages de chat', () => {
    let plugin;
    let mockContext;
    let mockRouter;

    beforeEach(() => {
        mockContext = {
            db: { 
                run: jest.fn().mockResolvedValue({ lastID: 1 }),
                get: jest.fn().mockResolvedValue(null)
            },
            eventBus: new EventBus(),
            sockets: { broadcastMessage: jest.fn() }
        };
        
        mockRouter = { use: jest.fn(), get: jest.fn(), post: jest.fn() };
        plugin = new ChatPlugin(mockContext);
    });

    it('devrait enregistrer les routes Express (Fichiers statiques, HTML et API POST)', () => {
        const mockIsAuth = jest.fn();
        const mockRequirePermission = jest.fn(() => jest.fn());
        
        plugin.registerRoutes(mockRouter, mockIsAuth, mockRequirePermission);

        expect(mockRouter.use).toHaveBeenCalledWith('/assets/chat', expect.any(Function));
        expect(mockRouter.get).toHaveBeenCalledWith('/chat', mockIsAuth, expect.any(Function), expect.any(Function));
        expect(mockRouter.post).toHaveBeenCalledWith('/api/chat/send', mockIsAuth, expect.any(Function), expect.any(Function), expect.any(Function));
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

    it('devrait retourner le manifeste du plugin', () => {
        expect(plugin.getManifest().id).toBe('chat');
    });
});
const ChatDispatcher = require('../classes/ChatDispatcher');

describe('ChatDispatcher - Routage temps réel', () => {
    it('devrait relayer le message aux websockets de l\'utilisateur ciblé', () => {
        const mockContext = {
            sockets: { broadcastMessage: jest.fn() }
        };
        const dispatcher = new ChatDispatcher(mockContext);
        const msgPayload = { text: 'Test', author: 'Almeris', platform: 'twitch' };

        dispatcher.handleMessage(42, msgPayload);

        expect(mockContext.sockets.broadcastMessage).toHaveBeenCalledWith(42, msgPayload);
    });
});
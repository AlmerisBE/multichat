const ActivityDispatcher = require('../classes/ActivityDispatcher');

describe('ActivityDispatcher', () => {
    let dispatcher;
    let mockContext;

    beforeEach(() => {
        mockContext = {
            db: { 
                logStreamEvent: jest.fn().mockResolvedValue(true)
            },
            sockets: { broadcastEvent: jest.fn() },
            onAirManager: { toggleState: jest.fn() }
        };
        dispatcher = new ActivityDispatcher(mockContext);
    });

    it('devrait logguer l\'événement classique et le diffuser', async () => {
        const ev = { platform: 'twitch', type: 'sub', username: 'Bob' };
        await dispatcher.handleEvent(1, ev);

        expect(mockContext.db.logStreamEvent).toHaveBeenCalledWith(1, ev);
        expect(mockContext.sockets.broadcastEvent).toHaveBeenCalledWith(1, ev);
        expect(mockContext.onAirManager.toggleState).not.toHaveBeenCalled();
    });

    it('devrait allumer la régie (On Air) si le flux signale "live_online"', async () => {
        const ev = { platform: 'youtube', type: 'live_online' };
        await dispatcher.handleEvent(2, ev);

        expect(mockContext.onAirManager.toggleState).toHaveBeenCalledWith(2, true);
        expect(mockContext.db.logStreamEvent).toHaveBeenCalledWith(2, ev);
        expect(mockContext.sockets.broadcastEvent).toHaveBeenCalledWith(2, ev);
    });

    it('devrait éteindre la régie si le flux signale "live_offline"', async () => {
        const ev = { platform: 'twitch', type: 'live_offline' };
        await dispatcher.handleEvent(3, ev);

        expect(mockContext.onAirManager.toggleState).toHaveBeenCalledWith(3, false);
        expect(mockContext.db.logStreamEvent).toHaveBeenCalledWith(3, ev);
        expect(mockContext.sockets.broadcastEvent).toHaveBeenCalledWith(3, ev);
    });
});

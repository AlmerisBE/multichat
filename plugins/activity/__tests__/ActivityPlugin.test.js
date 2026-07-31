const ActivityPlugin = require('../ActivityPlugin');
const EventBus = require('../../../core/events/EventBus');
const ActivityController = require('../classes/ActivityController');
const ActivityDispatcher = require('../classes/ActivityDispatcher');
const express = require('express');

jest.mock('../classes/ActivityController');
jest.mock('../classes/ActivityDispatcher');
jest.mock('../classes/ActivityRepository');

const ActivityRepository = require('../classes/ActivityRepository');

// On mocke `express.static` proprement
jest.mock('express', () => {
    return {
        static: jest.fn(() => 'static_middleware')
    };
});

describe('ActivityPlugin', () => {
    let plugin;
    let mockContext;

    beforeEach(() => {
        mockContext = {
            eventBus: new EventBus(),
            db: {}
        };

        ActivityRepository.mockClear();
        ActivityController.mockClear();
        ActivityDispatcher.mockClear();
        express.static.mockClear();

        ActivityDispatcher.prototype.handleEvent = jest.fn();

        plugin = new ActivityPlugin(mockContext);
    });

    it('devrait retourner le manifeste', () => {
        const manifest = plugin.getManifest();
        expect(manifest.id).toBe('activity');
        expect(manifest.name).toBe("Flux d'Activité");
    });

    it('devrait envoyer l\'historique d\'activité lors de la connexion d\'un client', async () => {
        const mockSocket = { emit: jest.fn() };
        const repoMock = ActivityRepository.mock.instances[0];
        repoMock.getRecentEvents.mockResolvedValue([{ type: 'sub' }]);

        await plugin.registerSocket(mockSocket, 42);

        await new Promise(process.nextTick);

        expect(repoMock.getRecentEvents).toHaveBeenCalledWith(42, 50);
        expect(mockSocket.emit).toHaveBeenCalledWith('activity-history', [{ type: 'sub' }]);
    });

    it('devrait écouter streamEvent et appeler dispatcher.handleEvent', async () => {
        const ev = { type: 'sub' };
        mockContext.eventBus.emit('streamEvent', { userId: 42, event: ev });

        await new Promise(process.nextTick);

        expect(plugin.dispatcher.handleEvent).toHaveBeenCalledWith(42, ev);
    });

    it('devrait exposer un dispatcher pour les événements', async () => {
        const dispatchers = plugin.getDispatchers();
        const ev = { type: 'follow' };

        await dispatchers.event(99, ev);

        expect(plugin.dispatcher.handleEvent).toHaveBeenCalledWith(99, ev);
    });

    describe('registerRoutes', () => {
        let mockRouter;
        let mockIsAuthenticated;
        let mockRequirePermission;

        beforeEach(() => {
            mockRouter = {
                use: jest.fn(),
                get: jest.fn()
            };
            mockIsAuthenticated = jest.fn();
            mockRequirePermission = jest.fn().mockReturnValue('permission_middleware');

            ActivityController.prototype.renderActivityPage = jest.fn();
        });

        it('devrait enregistrer les routes et middlewares', () => {
            plugin.registerRoutes(mockRouter, mockIsAuthenticated, mockRequirePermission);

            expect(express.static).toHaveBeenCalled();
            expect(mockRouter.use).toHaveBeenCalledWith('/assets/activity', 'static_middleware');

            expect(mockRequirePermission).toHaveBeenCalledWith('basic_features');
            expect(mockRouter.get).toHaveBeenCalledWith(
                '/activity',
                mockIsAuthenticated,
                'permission_middleware',
                expect.any(Function)
            );
        });

        it('devrait appeler controller.renderActivityPage lors de la requête GET /activity', () => {
            plugin.registerRoutes(mockRouter, mockIsAuthenticated, mockRequirePermission);

            const getRouteCall = mockRouter.get.mock.calls.find(call => call[0] === '/activity');
            const handler = getRouteCall[3];

            const req = { user: { id: 1 } };
            const res = { send: jest.fn() };

            handler(req, res);

            const controllerInstance = ActivityController.mock.instances[0];
            expect(controllerInstance.renderActivityPage).toHaveBeenCalledWith(req, res);
        });
    });
});
const FocalApp = require('../FocalApp');
const db = require('../database/DatabaseManager');
const express = require('express');
const http = require('http');
const Logger = require('../utils/Logger');

jest.mock('express', () => {
    const mockApp = { use: jest.fn(), set: jest.fn() };
    const expressMock = jest.fn(() => mockApp);
    expressMock.json = jest.fn(() => 'json_middleware');
    expressMock.urlencoded = jest.fn(() => 'urlencoded_middleware');
    return expressMock;
});
jest.mock('http', () => ({
    createServer: jest.fn(() => ({
        listen: jest.fn((port, cb) => cb())
    }))
}));
jest.mock('../database/DatabaseManager', () => ({
    _runMigrations: jest.fn().mockResolvedValue()
}));
jest.mock('../database/MigrationRunner', () => jest.fn().mockImplementation(() => ({
    run: jest.fn().mockResolvedValue()
})));
jest.mock('../sockets/SocketHandler', () => jest.fn().mockImplementation(() => ({ init: jest.fn(), io: { on: jest.fn() } })));
jest.mock('../platforms/PlatformManager', () => jest.fn().mockImplementation(() => ({ loadModules: jest.fn().mockResolvedValue() })));
jest.mock('../auth/SessionManager', () => jest.fn().mockImplementation(() => ({ createMiddleware: jest.fn(() => 'session_middleware') })));
jest.mock('../platforms/OnAirManager', () => jest.fn());
jest.mock('../routes/RouterManager', () => jest.fn().mockImplementation(() => ({ getRouter: jest.fn(() => 'router') })));
jest.mock('../plugins/PluginManager', () => jest.fn());
jest.mock('../modules/ModuleManager', () => jest.fn());
jest.mock('../events/EventBus', () => jest.fn());
jest.mock('../utils/Logger', () => ({ info: jest.fn(), error: jest.fn() }));
jest.mock('../../plugins/activity/classes/ActivityRepository', () => jest.fn().mockImplementation(() => ({
    getRecentEvents: jest.fn().mockResolvedValue([])
})));

describe('FocalApp', () => {
    let app;
    let config;

    beforeEach(() => {
        config = { PORT: 3001, plugins: {} };
        jest.clearAllMocks();
        app = new FocalApp(config);
    });

    it('devrait initialiser express et httpServer dans le constructeur', () => {
        expect(express).toHaveBeenCalled();
        expect(http.createServer).toHaveBeenCalledWith(app.expressApp);
    });

    it('devrait démarrer l\'application correctement', async () => {
        await app.start();

        const MigrationRunner = require('../database/MigrationRunner');
        expect(MigrationRunner).toHaveBeenCalled();
        expect(app.expressApp.use).toHaveBeenCalledWith('json_middleware');
        expect(app.expressApp.use).toHaveBeenCalledWith('urlencoded_middleware');
        expect(app.expressApp.use).toHaveBeenCalledWith('session_middleware');
        expect(app.expressApp.use).toHaveBeenCalledWith('/', 'router');

        expect(app.platforms.loadModules).toHaveBeenCalledWith('router');
        expect(app.httpServer.listen).toHaveBeenCalledWith(3001, expect.any(Function));
        expect(Logger.info).toHaveBeenCalledWith(expect.stringContaining('opérationnel sur le port 3001'));
    });
});

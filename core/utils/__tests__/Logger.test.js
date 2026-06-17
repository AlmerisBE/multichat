const Logger = require('../Logger');

describe('Logger', () => {
    let consoleLogSpy, consoleWarnSpy, consoleErrorSpy;

    beforeEach(() => {
        consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
        consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation();
        consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('devrait logger une info', () => {
        Logger.info('test info', 1, 2);
        expect(consoleLogSpy).toHaveBeenCalledWith('[INFO] test info', 1, 2);
    });

    it('devrait logger un warn', () => {
        Logger.warn('test warn', 1, 2);
        expect(consoleWarnSpy).toHaveBeenCalledWith('[WARN] test warn', 1, 2);
    });

    it('devrait logger une erreur', () => {
        Logger.error('test error', 1, 2);
        expect(consoleErrorSpy).toHaveBeenCalledWith('[ERROR] test error', 1, 2);
    });
});

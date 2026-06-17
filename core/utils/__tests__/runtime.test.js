describe('runtime', () => {
    let originalLog, originalWarn, originalError;
    let consoleLogSpy, consoleWarnSpy, consoleErrorSpy;

    beforeAll(() => {
        originalLog = console.log;
        originalWarn = console.warn;
        originalError = console.error;
    });

    afterAll(() => {
        console.log = originalLog;
        console.warn = originalWarn;
        console.error = originalError;
    });

    beforeEach(() => {
        consoleLogSpy = jest.fn();
        consoleWarnSpy = jest.fn();
        consoleErrorSpy = jest.fn();
        
        console.log = consoleLogSpy;
        console.warn = consoleWarnSpy;
        console.error = consoleErrorSpy;
        
        jest.resetModules();
    });

    it('devrait enrichir console.log, warn et error avec un timestamp', () => {
        require('../runtime'); 
        
        console.log('test log');
        console.warn('test warn');
        console.error('test error');

        expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringMatching(/^\[.*?\]$/), 'test log');
        expect(consoleWarnSpy).toHaveBeenCalledWith(expect.stringMatching(/^\[.*?\]$/), 'test warn');
        expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringMatching(/^\[.*?\]$/), 'test error');
    });
});

const BasePlugin = require('../BasePlugin');

describe('BasePlugin', () => {
    it('devrait définir les méthodes par défaut sans crasher', () => {
        const plugin = new BasePlugin({ mockContext: true });
        
        expect(plugin.context).toBeDefined();
        expect(() => plugin.registerRoutes()).not.toThrow();
        expect(() => plugin.registerSocket()).not.toThrow();
        expect(() => plugin.onUserActive()).not.toThrow();
        expect(() => plugin.onUserInactive()).not.toThrow();
        
        expect(plugin.getDispatchers()).toEqual({ message: null, event: null, members: null });
        expect(plugin.getManifest()).toBeNull();
    });
});
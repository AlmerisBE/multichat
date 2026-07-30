const EventBus = require('../EventBus');

describe('EventBus - Routage Multi-locataires', () => {
    let eventBus;

    beforeEach(() => {
        eventBus = new EventBus();
    });

    it('devrait router un événement vers le bus global ET le bus du locataire ciblé', () => {
        const globalMock = jest.fn();
        const userMock = jest.fn();
        const payload = { userId: 42, online: true };

        eventBus.on('onAirStatusChanged', globalMock); // Écoute globale
        eventBus.on('onAirStatusChanged', userMock, 42); // Écoute ciblée User 42

        eventBus.emit('onAirStatusChanged', payload);

        expect(globalMock).toHaveBeenCalledTimes(1);
        expect(globalMock).toHaveBeenCalledWith(payload);
        
        expect(userMock).toHaveBeenCalledTimes(1);
        expect(userMock).toHaveBeenCalledWith(payload);
    });

    it('ne devrait JAMAIS router un événement vers le mauvais utilisateur (Sécurité SaaS)', () => {
        const user42Mock = jest.fn();
        const user99Mock = jest.fn();
        const payload = { userId: 42, text: "Hello" };

        eventBus.on('chatMessage', user42Mock, 42);
        eventBus.on('chatMessage', user99Mock, 99);

        eventBus.emit('chatMessage', payload);

        expect(user42Mock).toHaveBeenCalledWith(payload);
        expect(user99Mock).not.toHaveBeenCalled(); // 🛡️ Le locataire 99 ne voit rien
    });

    it('ne devrait pas déclencher de callback après suppression (off)', () => {
        const mockCallback = jest.fn();

        eventBus.on('testEvent', mockCallback, 10);
        eventBus.off('testEvent', mockCallback, 10);
        
        eventBus.emit('testEvent', { userId: 10, data: 'hello' });

        expect(mockCallback).not.toHaveBeenCalled();
    });

    it('devrait libérer totalement la mémoire avec clearUser()', () => {
        const mockCallback = jest.fn();
        
        eventBus.on('testEvent', mockCallback, 55);
        expect(eventBus.userBuses.has(55)).toBe(true);

        eventBus.clearUser(55);
        
        expect(eventBus.userBuses.has(55)).toBe(false);
        eventBus.emit('testEvent', { userId: 55 });
        expect(mockCallback).not.toHaveBeenCalled();
    });
});
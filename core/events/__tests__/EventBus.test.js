const EventBus = require('../EventBus');

describe('EventBus - Cœur de communication', () => {
    let eventBus;

    // S'exécute avant chaque test pour repartir sur une base saine
    beforeEach(() => {
        eventBus = new EventBus();
    });

    it('devrait augmenter la limite de listeners par défaut', () => {
        expect(eventBus.getMaxListeners()).toBe(100);
    });

    it('devrait permettre de souscrire et émettre un événement', () => {
        const mockCallback = jest.fn(); // Création d'un espion (spy) Jest
        const payload = { userId: 1, online: true };

        eventBus.on('onAirStatusChanged', mockCallback);
        eventBus.emit('onAirStatusChanged', payload);

        // Vérifications
        expect(mockCallback).toHaveBeenCalledTimes(1);
        expect(mockCallback).toHaveBeenCalledWith(payload);
    });

    it('ne devrait pas déclencher de callback après suppression (off)', () => {
        const mockCallback = jest.fn();

        eventBus.on('testEvent', mockCallback);
        eventBus.off('testEvent', mockCallback); // On retire l'écouteur
        eventBus.emit('testEvent', { data: 'hello' });

        expect(mockCallback).not.toHaveBeenCalled();
    });
});
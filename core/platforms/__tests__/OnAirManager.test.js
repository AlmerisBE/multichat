const OnAirManager = require('../OnAirManager');
const EventBus = require('../../events/EventBus');

describe('OnAirManager - Gestion globale du direct', () => {
    let onAirManager;
    let mockUserManager;
    let mockSockets;
    let eventBus;

    beforeEach(() => {
        // 1. Faux gestionnaire d'état utilisateur (Simulation de la Map)
        mockUserManager = {
            getOnAirState: jest.fn(),
            setOnAirState: jest.fn()
        };

        // 2. Faux gestionnaire de WebSockets
        mockSockets = {
            broadcastOnAirState: jest.fn()
        };

        // 3. Vrai EventBus (pour tester l'écoute réelle des événements)
        eventBus = new EventBus();
        jest.spyOn(eventBus, 'emit'); // On espionne les émissions

        // Instanciation de la cible
        onAirManager = new OnAirManager(mockUserManager, mockSockets, eventBus);
    });

    describe('getState()', () => {
        it('devrait retourner l\'état actuel via le userManager', () => {
            mockUserManager.getOnAirState.mockReturnValue(true);
            expect(onAirManager.getState(42)).toBe(true);
            expect(mockUserManager.getOnAirState).toHaveBeenCalledWith(42);
        });
    });

    describe('toggleState()', () => {
        it('devrait mettre à jour l\'état, diffuser via socket et alerter le Bus', () => {
            const userId = 1;
            const targetState = true;

            const result = onAirManager.toggleState(userId, targetState);

            expect(result).toBe(true);
            expect(mockUserManager.setOnAirState).toHaveBeenCalledWith(userId, targetState);
            expect(mockSockets.broadcastOnAirState).toHaveBeenCalledWith(userId, targetState);
            expect(eventBus.emit).toHaveBeenCalledWith('onAirStatusChanged', { userId, online: targetState });
        });
    });

    describe('Écoute de l\'événement "rollbackOnAir"', () => {
        it('devrait basculer l\'état OnAir sur FALSE en cas de rollback d\'une plateforme', () => {
            // On espionne notre propre méthode toggleState
            jest.spyOn(onAirManager, 'toggleState').mockImplementation(() => {});

            // On simule une erreur fatale d'API sur Twitch qui demande un rollback pour l'utilisateur 10
            eventBus.emit('rollbackOnAir', { userId: 10 });

            // L'écouteur dans le constructor du OnAirManager a dû intercepter le signal et forcer l'extinction
            expect(onAirManager.toggleState).toHaveBeenCalledWith(10, false);
        });
    });
});
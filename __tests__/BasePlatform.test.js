const BasePlatform = require('../core/platforms/BasePlatform');
const EventBus = require('../core/events/EventBus');

// 🤫 Mock du Logger pour éviter de polluer la console de test
jest.mock('../core/utils/Logger', () => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn()
}));

describe('BasePlatform - Classe abstraite des plateformes', () => {
    let platform;
    let mockContext;
    const testUserId = 42;

    beforeEach(() => {
        mockContext = {
            eventBus: new EventBus()
        };
        jest.spyOn(mockContext.eventBus, 'emit');

        platform = new BasePlatform('test_platform', { dependsOnAir: true }, mockContext, testUserId);
    });

    describe('Méthodes Abstraites (Interfaces)', () => {
        it('devrait lever une erreur si init() n\'est pas surchargée', async () => {
            await expect(platform.init()).rejects.toThrow('[test_platform] init() non implémentée.');
        });

        it('devrait lever une erreur si connect() n\'est pas surchargée', () => {
            expect(() => platform.connect()).toThrow('[test_platform] connect() non implémentée.');
        });
    });

    describe('Gestion du cycle de vie (On Air / Veille)', () => {
        it('devrait s\'allumer et appeler _startLiveServices au signal OnAirWakeUp', () => {
            jest.spyOn(platform, '_startLiveServices').mockReturnValue(true);
            
            expect(platform.isOnAir).toBe(false);
            const result = platform.onAirWakeUp();
            
            expect(platform.isOnAir).toBe(true);
            expect(platform._startLiveServices).toHaveBeenCalledTimes(1);
            expect(result).toBe(true);
        });

        it('devrait s\'éteindre et appeler _stopLiveServices au signal OnAirSleep', () => {
            platform.isOnAir = true;
            jest.spyOn(platform, '_stopLiveServices');

            platform.onAirSleep();

            expect(platform.isOnAir).toBe(false);
            expect(platform._stopLiveServices).toHaveBeenCalledTimes(1);
        });
    });

    describe('Routage des Émissions vers l\'EventBus', () => {
        it('devrait émettre un message de chat proprement formaté', () => {
            platform.emitMessage('Almeris', 'Salut le live !', '#FF0000');

            expect(mockContext.eventBus.emit).toHaveBeenCalledWith('chatMessage', {
                userId: testUserId,
                msg: expect.objectContaining({
                    platform: 'test_platform',
                    author: 'Almeris',
                    text: 'Salut le live !',
                    color: '#FF0000',
                    timestamp: expect.any(Number) // Vérifie que c'est bien un timestamp
                })
            });
        });

        it('devrait émettre un événement de stream (Sub/Dons) proprement formaté', () => {
            platform.emitEvent('sub', 'Bobby', 'Abonnement Tier 1');

            expect(mockContext.eventBus.emit).toHaveBeenCalledWith('streamEvent', {
                userId: testUserId,
                event: expect.objectContaining({
                    platform: 'test_platform',
                    type: 'sub',
                    username: 'Bobby',
                    detail_text: 'Abonnement Tier 1'
                })
            });
        });

        it('ne devrait rien émettre si la plateforme n\'est liée à aucun utilisateur', () => {
            // Création d'une plateforme "Maître" (sans userId, utilisée par le routeur OAuth public)
            const masterPlatform = new BasePlatform('master', {}, mockContext, null);
            masterPlatform.emitRollback();
            
            expect(mockContext.eventBus.emit).not.toHaveBeenCalled();
        });
    });

    describe('Écoute Automatique du Bus Global', () => {
        it('devrait se réveiller automatiquement (dependsOnAir: true) si le bus signale un direct', () => {
            jest.spyOn(platform, 'onAirWakeUp');
            
            // Le serveur signale que l'utilisateur 42 passe en direct
            mockContext.eventBus.emit('onAirStatusChanged', { userId: testUserId, online: true });

            expect(platform.onAirWakeUp).toHaveBeenCalledTimes(1);
        });

        it('devrait ignorer les signaux concernant un autre utilisateur', () => {
            jest.spyOn(platform, 'onAirWakeUp');
            
            // Le serveur signale que l'utilisateur 99 passe en direct
            mockContext.eventBus.emit('onAirStatusChanged', { userId: 99, online: true });

            // La plateforme appartenant à l'utilisateur 42 ne doit pas réagir !
            expect(platform.onAirWakeUp).not.toHaveBeenCalled();
        });
    });
});
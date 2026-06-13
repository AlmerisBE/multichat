const PlatformManager = require('../PlatformManager');
const BasePlatform = require('../BasePlatform');

// Mock du Logger
jest.mock('../../utils/Logger', () => ({
    info: jest.fn(), error: jest.fn()
}));

// Création d'une fausse plateforme pour nos tests sans dépendre de Twitch/YouTube réels
class FakePlatform extends BasePlatform {
    async init() { return true; }
    async loadUserCredentials(userId) { return userId === 1; } // Succès uniquement pour l'user 1
    connect() {}
    destroy() {}
    async getMetrics() { return { viewers: 100 }; }
}

describe('PlatformManager', () => {
    let platformManager;
    let mockContext;
    let mockConfig;

    beforeEach(() => {
        mockConfig = {
            platforms: {
                fake: { enabled: true }
            }
        };
        mockContext = { eventBus: {} };
        
        // On trompe require() pour charger notre fausse plateforme
        jest.mock('../../platforms/fake', () => FakePlatform, { virtual: true });

        platformManager = new PlatformManager(mockConfig, mockContext);
    });

    describe('Initialisation de session utilisateur (initializeUserSession)', () => {
        it('devrait instancier la plateforme, charger les credentials et la stocker', async () => {
            const result = await platformManager.initializeUserSession(1);
            
            expect(result).toBe(true); // atLeastOneReady
            expect(platformManager.userPlatforms.has(1)).toBe(true);
            expect(platformManager.userPlatforms.get(1).has('fake')).toBe(true);
        });

        it('ne devrait pas marquer comme prête si les credentials échouent', async () => {
            const result = await platformManager.initializeUserSession(99); // L'user 99 échoue dans notre mock
            
            expect(result).toBe(false);
            expect(platformManager.userPlatforms.has(99)).toBe(true); // L'instance existe mais n'est pas connectée
        });
    });

    describe('Agrégation de métriques (getMetrics)', () => {
        it('devrait retourner les métriques combinées de toutes les plateformes actives', async () => {
            await platformManager.initializeUserSession(1); // On initialise la session
            
            const metrics = await platformManager.getMetrics(1);
            
            expect(metrics).toHaveProperty('fake');
            expect(metrics.fake.viewers).toBe(100);
        });

        it('devrait retourner un objet vide si l\'utilisateur n\'a pas de session', async () => {
            const metrics = await platformManager.getMetrics(404);
            expect(metrics).toEqual({});
        });
    });

    describe('Destruction de session (destroyUserSession)', () => {
        it('devrait appeler destroy() sur les instances et vider la Map', async () => {
            await platformManager.initializeUserSession(1);
            const fakeInstance = platformManager.userPlatforms.get(1).get('fake');
            jest.spyOn(fakeInstance, 'destroy');

            platformManager.destroyUserSession(1);

            expect(fakeInstance.destroy).toHaveBeenCalledTimes(1);
            expect(platformManager.userPlatforms.has(1)).toBe(false);
        });
    });
});
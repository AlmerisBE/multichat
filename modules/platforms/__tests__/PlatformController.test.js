const PlatformController = require('../classes/PlatformController');

describe('PlatformController - Gestion des liaisons API', () => {
    let controller;
    let mockContext;
    let req, res;

    beforeEach(() => {
        mockContext = {
            db: {
                updatePlatformStatus: jest.fn().mockResolvedValue(true),
                getPlatformOAuthConfig: jest.fn().mockResolvedValue({ tokens_json: '{}', is_enabled: 1 }),
                deleteTokens: jest.fn().mockResolvedValue(true)
            },
            onAirManager: {
                getState: jest.fn().mockReturnValue(false),
                toggleState: jest.fn()
            },
            platforms: {
                masterInstances: new Map([
                    ['twitch', { getManifest: () => ({ id: 'twitch' }), oauthManager: { getAuthUrl: () => 'http://auth.twitch' }, emit: jest.fn() }]
                ])
            }
        };

        controller = new PlatformController(mockContext);

        req = { session: { userId: 42 }, body: {}, params: {} };
        res = { json: jest.fn(), status: jest.fn().mockReturnThis(), redirect: jest.fn() };
    });

    it('devrait retourner le manifeste de toutes les plateformes', () => {
        controller.getManifest(req, res);
        expect(res.json).toHaveBeenCalledWith({ twitch: { id: 'twitch' } });
    });

    it('devrait basculer l\'état OnAir de l\'utilisateur', () => {
        controller.toggleOnAir(req, res);
        expect(mockContext.onAirManager.toggleState).toHaveBeenCalledWith(42, true);
        expect(res.json).toHaveBeenCalledWith({ success: true, isOnAir: false });
    });

    it('devrait activer/désactiver une plateforme (RGPD)', async () => {
        req.body = { platform: 'twitch', enabled: true };
        await controller.togglePlatform(req, res);
        expect(mockContext.db.updatePlatformStatus).toHaveBeenCalledWith(42, 'twitch', 1);
        expect(res.json).toHaveBeenCalledWith({ success: true });
    });

    it('devrait retourner le statut d\'une plateforme', async () => {
        req.params.platform = 'twitch';
        await controller.getPlatformStatus(req, res);
        expect(res.json).toHaveBeenCalledWith({ hasTokens: true, isEnabled: true });
    });

    it('devrait rediriger vers l\'URL d\'authentification OAuth', () => {
        req.params.platform = 'twitch';
        controller.getAuthUrl(req, res);
        expect(res.redirect).toHaveBeenCalledWith('http://auth.twitch');
    });

    it('devrait supprimer les jetons et déconnecter la plateforme', async () => {
        req.params.platform = 'twitch';
        await controller.deletePlatform(req, res);
        expect(mockContext.db.deleteTokens).toHaveBeenCalledWith(42, 'twitch');
        expect(mockContext.platforms.masterInstances.get('twitch').emit).toHaveBeenCalledWith('oauth_force_disconnect', 42);
        expect(res.json).toHaveBeenCalledWith({ success: true });
    });

    it('devrait gérer les exceptions internes (Erreur 500)', async () => {
        mockContext.db.updatePlatformStatus.mockRejectedValue(new Error('DB Error'));
        await controller.togglePlatform(req, res);
        expect(res.status).toHaveBeenCalledWith(500);

        mockContext.db.getPlatformOAuthConfig.mockRejectedValue(new Error('DB Error'));
        await controller.getPlatformStatus(req, res);
        expect(res.status).toHaveBeenCalledWith(500);

        mockContext.db.deleteTokens.mockRejectedValue(new Error('DB Error'));
        await controller.deletePlatform(req, res);
        expect(res.status).toHaveBeenCalledWith(500);
    });
});
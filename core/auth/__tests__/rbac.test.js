const requirePermission = require('../rbac');

const mockUserRepoInstance = {
    getUserPermissions: jest.fn()
};
jest.mock('../classes/UserRepository', () => {
    return jest.fn(() => mockUserRepoInstance);
});

// Mock du Logger pour étouffer les logs asynchrones du Singleton DB
jest.mock('../../utils/Logger', () => ({
    info: jest.fn(), warn: jest.fn(), error: jest.fn()
}));

describe('RBAC Middleware - Sécurité des routes', () => {
    let req, res, next;

    beforeEach(() => {
        req = { session: { userId: 1 } };
        res = { 
            status: jest.fn().mockReturnThis(), 
            json: jest.fn() 
        };
        next = jest.fn();
        jest.clearAllMocks();
    });

    it('devrait rejeter avec une erreur 401 si l\'utilisateur n\'est pas connecté', async () => {
        req.session = null; // Aucune session
        const middleware = requirePermission('ban_users');
        
        await middleware(req, res, next);
        
        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.json).toHaveBeenCalledWith({ error: "Non authentifié." });
        expect(next).not.toHaveBeenCalled();
    });

    it('devrait gérer les erreurs internes de base de données (Erreur 500)', async () => {
        mockUserRepoInstance.getUserPermissions.mockRejectedValue(new Error('Crash DB'));
        const middleware = requirePermission('ban_users');
        
        await middleware(req, res, next);
        
        expect(res.status).toHaveBeenCalledWith(500);
        expect(res.json).toHaveBeenCalledWith({ error: "Erreur lors de la vérification des droits." });
        expect(next).not.toHaveBeenCalled();
    });

    it('devrait passer au middleware suivant (Super-Administrateur "*")', async () => {
        mockUserRepoInstance.getUserPermissions.mockResolvedValue({ role_name: 'admin', permissions: ['*'] });
        const middleware = requirePermission('ban_users');
        
        await middleware(req, res, next);
        
        expect(next).toHaveBeenCalledTimes(1);
    });

    it('devrait passer au middleware suivant si l\'utilisateur a la permission exacte', async () => {
        mockUserRepoInstance.getUserPermissions.mockResolvedValue({ role_name: 'moderator', permissions: ['ban_users', 'view_users'] });
        const middleware = requirePermission('ban_users');
        
        await middleware(req, res, next);
        
        expect(next).toHaveBeenCalledTimes(1);
    });

    it('devrait rejeter avec une erreur 403 si l\'utilisateur n\'a pas la permission requise', async () => {
        mockUserRepoInstance.getUserPermissions.mockResolvedValue({ role_name: 'freemium', permissions: ['basic_features'] });
        const middleware = requirePermission('premium_features');
        
        await middleware(req, res, next);
        
        expect(res.status).toHaveBeenCalledWith(403);
        expect(res.json).toHaveBeenCalledWith({ error: "Accès refusé. Nécessite la permission : premium_features" });
        expect(next).not.toHaveBeenCalled();
    });
});
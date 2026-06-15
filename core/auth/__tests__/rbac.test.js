const requirePermission = require('../rbac');
const db = require('../../database/DatabaseManager');

// ⚡ NOUVEAU : Mock du Logger pour étouffer les logs asynchrones du Singleton DB
jest.mock('../../utils/Logger', () => ({
    info: jest.fn(), warn: jest.fn(), error: jest.fn()
}));

// Mock de la base de données
jest.mock('../../database/DatabaseManager');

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

    it('devrait autoriser le passage (next) au Super-Admin grâce au joker "*"', async () => {
        db.getUserPermissions.mockResolvedValue({ role_name: 'super-admin', permissions: ['*'] });
        const middleware = requirePermission('some_random_permission');
        
        await middleware(req, res, next);
        
        expect(next).toHaveBeenCalledTimes(1);
    });

    it('devrait autoriser le passage si l\'utilisateur possède la permission exacte', async () => {
        db.getUserPermissions.mockResolvedValue({ role_name: 'admin', permissions: ['view_users', 'ban_users'] });
        const middleware = requirePermission('view_users');
        
        await middleware(req, res, next);
        
        expect(next).toHaveBeenCalledTimes(1);
    });

    it('devrait rejeter avec une erreur 403 si l\'utilisateur n\'a pas la permission requise', async () => {
        db.getUserPermissions.mockResolvedValue({ role_name: 'freemium', permissions: ['basic_features'] });
        const middleware = requirePermission('premium_features');
        
        await middleware(req, res, next);
        
        expect(res.status).toHaveBeenCalledWith(403);
        expect(res.json).toHaveBeenCalledWith({ error: "Accès refusé. Nécessite la permission : premium_features" });
        expect(next).not.toHaveBeenCalled();
    });
});
const UsersController = require('../classes/UsersController');

const mockAdminRepoInstance = {
    getUsersListForAdmin: jest.fn().mockResolvedValue([{ id: 1, username: 'Almeris' }]),
    toggleUserBan: jest.fn().mockResolvedValue(true)
};
jest.mock('../classes/AdminUserRepository', () => jest.fn(() => mockAdminRepoInstance));

describe('UsersController - Modération des Utilisateurs', () => {
    let controller;
    let mockContext;
    let req;
    let res;

    beforeEach(() => {
        mockContext = {
            db: {
                all: jest.fn().mockResolvedValue([{ id: 1, username: 'Almeris' }]),
                run: jest.fn().mockResolvedValue({ changes: 1 })
            },
            platforms: {
                destroyUserSession: jest.fn()
            }
        };
        controller = new UsersController(mockContext);

        req = { params: {}, body: {} };
        res = {
            json: jest.fn(),
            status: jest.fn().mockReturnThis()
        };
    });

    it('devrait récupérer la liste des utilisateurs pour l\'administration', async () => {
        await controller.getUsers(req, res);
        
        expect(mockAdminRepoInstance.getUsersListForAdmin).toHaveBeenCalledTimes(1);
        expect(res.json).toHaveBeenCalledWith([{ id: 1, username: 'Almeris' }]);
    });

    it('devrait bannir un utilisateur et détruire sa session de stream active', async () => {
        req.params.id = 42;
        req.body.is_banned = true;

        await controller.toggleUserBan(req, res);

        expect(mockAdminRepoInstance.toggleUserBan).toHaveBeenCalledWith(42, true);
        expect(mockContext.platforms.destroyUserSession).toHaveBeenCalledWith(42);
        expect(res.json).toHaveBeenCalledWith({ success: true, message: "Utilisateur banni." });
    });

    it('devrait réhabiliter un utilisateur sans détruire de session', async () => {
        req.params.id = 42;
        req.body.is_banned = false; // Réhabilitation

        await controller.toggleUserBan(req, res);

        expect(mockAdminRepoInstance.toggleUserBan).toHaveBeenCalledWith(42, false);
        expect(mockContext.platforms.destroyUserSession).not.toHaveBeenCalled();
        expect(res.json).toHaveBeenCalledWith({ success: true, message: "Utilisateur réhabilité." });
    });

    it('devrait gérer les exceptions internes (Erreur 500/400)', async () => {
        mockAdminRepoInstance.getUsersListForAdmin.mockRejectedValue(new Error('DB Error'));
        await controller.getUsers(req, res);
        expect(res.status).toHaveBeenCalledWith(500);

        mockAdminRepoInstance.toggleUserBan.mockRejectedValue(new Error('DB Error'));
        await controller.toggleUserBan(req, res);
        expect(res.status).toHaveBeenCalledWith(400); // 400 selon votre code actuel
    });
});
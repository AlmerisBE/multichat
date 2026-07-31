const SuperAdminController = require('../classes/SuperAdminController');

describe('SuperAdminController - Matrice RBAC', () => {
    let controller;
    let mockContext;
    let req, res;

    beforeEach(() => {
        mockContext = {
            db: {
                all: jest.fn().mockResolvedValue([{ id: 1, name: 'admin', permissions: '["view_users"]' }]),
                run: jest.fn().mockResolvedValue()
            }
        };

        controller = new SuperAdminController(mockContext);
        req = { params: {}, body: {} };
        res = { json: jest.fn(), status: jest.fn().mockReturnThis() };
    });

    it('devrait retourner la liste des rôles avec leurs permissions parsées', async () => {
        await controller.getRoles(req, res);
        expect(res.json).toHaveBeenCalledWith([{ id: 1, name: 'admin', permissions: ['view_users'] }]);
    });

    it('devrait mettre à jour les permissions d\'un rôle standard', async () => {
        req.params.id = 2; // Pas super-admin
        req.body.permissions = ['ban_users'];

        await controller.updateRolePermissions(req, res);

        expect(mockContext.db.run).toHaveBeenCalledWith(
            expect.stringContaining('UPDATE roles SET permissions'),
            ['["ban_users"]', 2]
        );
        expect(res.json).toHaveBeenCalledWith({ success: true });
    });

    it('devrait interdire la modification du rôle Super-Administrateur (ID 1)', async () => {
        req.params.id = 1;
        req.body.permissions = [];

        await controller.updateRolePermissions(req, res);
        expect(res.status).toHaveBeenCalledWith(403);
        expect(mockContext.db.run).not.toHaveBeenCalled();
    });

    it('devrait rejeter un format de permissions invalide', async () => {
        req.params.id = 2;
        req.body.permissions = "ceci n'est pas un tableau";

        await controller.updateRolePermissions(req, res);
        expect(res.status).toHaveBeenCalledWith(400);
    });

    it('devrait gérer les exceptions internes (Erreur 500)', async () => {
        mockContext.db.all.mockRejectedValue(new Error('DB Error'));
        await controller.getRoles(req, res);
        expect(res.status).toHaveBeenCalledWith(500);

        req.params.id = 2;
        req.body.permissions = ['*'];
        mockContext.db.run.mockRejectedValue(new Error('DB Error'));
        await controller.updateRolePermissions(req, res);
        expect(res.status).toHaveBeenCalledWith(500);
    });
});
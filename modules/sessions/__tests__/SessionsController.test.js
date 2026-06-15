const SessionsController = require('../classes/SessionsController');

describe('SessionsController - Gestion d\'historique', () => {
    it('devrait supprimer une session et retourner 200', async () => {
        const mockContext = { db: { deleteStreamSession: jest.fn().mockResolvedValue(true) } };
        const controller = new SessionsController(mockContext);
        
        const req = { params: { id: 99 }, session: { userId: 42 } };
        const res = { json: jest.fn(), status: jest.fn().mockReturnThis() };

        await controller.deleteSession(req, res);

        expect(mockContext.db.deleteStreamSession).toHaveBeenCalledWith(99, 42);
        expect(res.json).toHaveBeenCalledWith({ success: true });
    });

    it('devrait gérer la suppression et les erreurs', async () => {
        const mockContext = { db: { deleteStreamSession: jest.fn() } };
        const controller = new SessionsController(mockContext);
        const req = { params: { id: 99 }, session: { userId: 42 } };
        const res = { json: jest.fn(), status: jest.fn().mockReturnThis() };

        // Succès
        mockContext.db.deleteStreamSession.mockResolvedValue(true);
        await controller.deleteSession(req, res);
        expect(res.json).toHaveBeenCalledWith({ success: true });

        // Erreur
        mockContext.db.deleteStreamSession.mockRejectedValue(new Error('DB Error'));
        await controller.deleteSession(req, res);
        expect(res.status).toHaveBeenCalledWith(500);
    });
});
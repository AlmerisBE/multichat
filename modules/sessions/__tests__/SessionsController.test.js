const SessionsController = require('../classes/SessionsController');

describe('SessionsController - Gestion d\'historique', () => {
    let mockContext;
    let controller;

    beforeEach(() => {
        mockContext = { 
            db: { 
                run: jest.fn().mockResolvedValue({ lastID: 1, changes: 1 }) 
            } 
        };
        controller = new SessionsController(mockContext);
    });

    it('devrait supprimer une session et retourner 200', async () => {
        const req = { params: { id: 99 }, session: { userId: 42 } };
        const res = { json: jest.fn(), status: jest.fn().mockReturnThis() };

        await controller.deleteSession(req, res);

        // ⚡ On vérifie que la requête SQL a bien été émise
        expect(mockContext.db.run).toHaveBeenCalled();
        expect(res.json).toHaveBeenCalledWith({ success: true });
    });

    it('devrait gérer la suppression et les erreurs', async () => {
        const req = { params: { id: 99 }, session: { userId: 42 } };
        const res = { json: jest.fn(), status: jest.fn().mockReturnThis() };

        mockContext.db.run.mockRejectedValue(new Error('DB Error'));
        await controller.deleteSession(req, res);
        
        expect(res.status).toHaveBeenCalledWith(500);
    });
});
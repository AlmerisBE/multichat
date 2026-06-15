const ProfileController = require('../classes/ProfileController');
const mailer = require('../../../core/utils/Mailer');

jest.mock('../../../core/utils/Mailer', () => ({
    sendEmailVerification: jest.fn().mockResolvedValue(true)
}));

describe('ProfileController - Gestion du compte', () => {
    let controller;
    let mockContext;
    let req, res;

    beforeEach(() => {
        mockContext = {
            db: {
                getUserProfile: jest.fn().mockResolvedValue({ email: 'old@test.com' }),
                getUserByEmail: jest.fn().mockResolvedValue(null),
                updateUserProfile: jest.fn().mockResolvedValue(true)
            }
        };

        controller = new ProfileController(mockContext);
        req = { session: { userId: 42 }, body: {}, headers: { host: 'localhost' } };
        res = { json: jest.fn(), status: jest.fn().mockReturnThis() };
        jest.clearAllMocks();
    });

    it('devrait récupérer le profil de l\'utilisateur', async () => {
        await controller.getProfile(req, res);
        expect(mockContext.db.getUserProfile).toHaveBeenCalledWith(42);
        expect(res.json).toHaveBeenCalledWith({ email: 'old@test.com' });
    });

    it('devrait mettre à jour le profil sans changer d\'email', async () => {
        req.body = { first_name: 'John', email: 'old@test.com' };
        await controller.updateProfile(req, res);
        expect(mockContext.db.updateUserProfile).toHaveBeenCalledWith(42, req.body, null);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
        expect(mailer.sendEmailVerification).not.toHaveBeenCalled();
    });

    it('devrait mettre à jour le profil ET envoyer un email de validation si l\'email change', async () => {
        req.body = { email: 'new@test.com' };
        await controller.updateProfile(req, res);
        
        expect(mockContext.db.updateUserProfile).toHaveBeenCalledWith(42, req.body, expect.objectContaining({
            email: 'new@test.com', token: expect.any(String)
        }));
        expect(mailer.sendEmailVerification).toHaveBeenCalledWith('new@test.com', expect.any(String));
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining("Un email de validation a été envoyé") }));
    });

    it('devrait rejeter le changement d\'email si l\'adresse est déjà prise', async () => {
        req.body = { email: 'taken@test.com' };
        mockContext.db.getUserByEmail.mockResolvedValue({ id: 99 }); // Un autre utilisateur

        await controller.updateProfile(req, res);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({ error: "Cette adresse email est déjà utilisée par un autre compte." });
    });

    it('devrait gérer les exceptions internes (Erreur 500)', async () => {
        mockContext.db.getUserProfile.mockRejectedValue(new Error('DB Error'));
        await controller.getProfile(req, res);
        expect(res.status).toHaveBeenCalledWith(500);

        mockContext.db.updateUserProfile.mockRejectedValue(new Error('DB Error'));
        await controller.updateProfile(req, res);
        expect(res.status).toHaveBeenCalledWith(500);
    });

    it('devrait gérer les erreurs internes 500', async () => {
        mockContext.db.getUserProfile.mockRejectedValue(new Error('Crash'));
        await controller.getProfile(req, res);
        expect(res.status).toHaveBeenCalledWith(500);

        await controller.updateProfile(req, res);
        expect(res.status).toHaveBeenCalledWith(500);
    });
});
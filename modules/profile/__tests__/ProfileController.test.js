const ProfileController = require('../classes/ProfileController');

const mockUserRepoInstance = {
    getUserProfile: jest.fn(),
    getUserByEmail: jest.fn(),
    updateUserProfile: jest.fn()
};

jest.mock('../../../core/auth/classes/UserRepository', () => {
    return jest.fn(() => mockUserRepoInstance);
});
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
            db: {}
        };
        controller = new ProfileController(mockContext);
        req = { session: { userId: 42 }, body: {}, headers: { host: 'localhost' } };
        res = { json: jest.fn(), status: jest.fn().mockReturnThis() };
        jest.clearAllMocks();
    });

    it('devrait récupérer le profil de l\'utilisateur', async () => {
        mockUserRepoInstance.getUserProfile.mockResolvedValue({ email: 'old@test.com' });
        await controller.getProfile(req, res);
        expect(mockUserRepoInstance.getUserProfile).toHaveBeenCalledWith(42);
        expect(res.json).toHaveBeenCalledWith({ email: 'old@test.com' });
    });

    it('devrait mettre à jour le profil sans changer d\'email', async () => {
        req.body = { first_name: 'John', email: 'old@test.com' };
        mockUserRepoInstance.getUserProfile.mockResolvedValue({ email: 'old@test.com' });
        await controller.updateProfile(req, res);
        expect(mockUserRepoInstance.updateUserProfile).toHaveBeenCalledWith(42, req.body, null);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
        expect(mailer.sendEmailVerification).not.toHaveBeenCalled();
    });

    it('devrait mettre à jour le profil ET envoyer un email de validation si l\'email change', async () => {
        req.body = { email: 'new@test.com' };
        mockUserRepoInstance.getUserProfile.mockResolvedValue({ email: 'old@test.com' });
        mockUserRepoInstance.getUserByEmail.mockResolvedValue(null);
        await controller.updateProfile(req, res);
        
        expect(mockUserRepoInstance.updateUserProfile).toHaveBeenCalledWith(42, req.body, expect.objectContaining({
            email: 'new@test.com', token: expect.any(String)
        }));
        expect(mailer.sendEmailVerification).toHaveBeenCalledWith('new@test.com', expect.any(String));
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining("Un email de validation a été envoyé") }));
    });

    it('devrait rejeter le changement d\'email si l\'adresse est déjà prise', async () => {
        req.body = { email: 'new@test.com' };
        mockUserRepoInstance.getUserProfile.mockResolvedValue({ email: 'old@test.com' });
        mockUserRepoInstance.getUserByEmail.mockResolvedValue({ id: 99 }); // Apparaît comme appartenant à un autre

        await controller.updateProfile(req, res);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({ error: "Cette adresse email est déjà utilisée par un autre compte." });
    });

    it('devrait gérer les erreurs internes de BDD (Erreur 500)', async () => {
        mockUserRepoInstance.getUserProfile.mockRejectedValue(new Error('Erreur DB'));
        await controller.getProfile(req, res);
        expect(res.status).toHaveBeenCalledWith(500);

        mockUserRepoInstance.updateUserProfile.mockRejectedValue(new Error('Erreur DB'));
        await controller.updateProfile(req, res);
        expect(res.status).toHaveBeenCalledWith(500);
    });

    it('devrait gérer les erreurs internes 500', async () => {
        mockUserRepoInstance.getUserProfile.mockRejectedValue(new Error('Crash'));
        await controller.getProfile(req, res);
        expect(res.status).toHaveBeenCalledWith(500);

        await controller.updateProfile(req, res);
        expect(res.status).toHaveBeenCalledWith(500);
    });
});
const SecurityController = require('../classes/SecurityController');
const bcrypt = require('bcrypt');
const { verify } = require('otplib');

jest.mock('bcrypt', () => ({ compare: jest.fn(), hash: jest.fn() }));
jest.mock('otplib', () => ({
    generateSecret: jest.fn(() => 'SECRET123'),
    verify: jest.fn(),
    generateURI: jest.fn(() => 'otpauth://totp/Test')
}));
jest.mock('qrcode', () => ({ toDataURL: jest.fn().mockResolvedValue('data:image/png;base64,123') }));

jest.mock('../../../core/auth/classes/UserRepository', () => {
    return jest.fn().mockImplementation(() => ({
        getUserByIdForAuth: jest.fn().mockResolvedValue({ id: 42, password_hash: 'hash', totp_secret: 'SECRET123', is_totp_enabled: 0 }),
        updateUserPassword: jest.fn().mockResolvedValue(true),
        updateTOTP: jest.fn().mockResolvedValue(true)
    }));
});

describe('SecurityController - Mots de passe et A2F', () => {
    let controller;
    let mockContext;
    let req, res;

    beforeEach(() => {
        mockContext = {
            db: {
                getUserByIdForAuth: jest.fn().mockResolvedValue({ id: 42, password_hash: 'hash', totp_secret: 'SECRET123', is_totp_enabled: 0 }),
                updateUserPassword: jest.fn().mockResolvedValue(true),
                updateTOTP: jest.fn().mockResolvedValue(true)
            }
        };

        controller = new SecurityController(mockContext);
        req = { session: { userId: 42 }, body: {} };
        res = { json: jest.fn(), status: jest.fn().mockReturnThis() };
    });

    it('devrait récupérer le statut A2F', async () => {
        await controller.getSecurityStatus(req, res);
        expect(res.json).toHaveBeenCalledWith({ is_totp_enabled: false });
    });

    it('devrait modifier le mot de passe si l\'ancien est correct', async () => {
        req.body = { currentPassword: 'old', newPassword: 'new' };
        bcrypt.compare.mockResolvedValue(true);
        bcrypt.hash.mockResolvedValue('new_hash');

        await controller.updatePassword(req, res);
        expect(controller.userRepo.updateUserPassword).toHaveBeenCalledWith(42, 'new_hash');
        expect(res.json).toHaveBeenCalledWith({ success: true });
    });

    it('devrait rejeter le changement de mot de passe si l\'ancien est faux', async () => {
        req.body = { currentPassword: 'wrong', newPassword: 'new' };
        bcrypt.compare.mockResolvedValue(false);

        await controller.updatePassword(req, res);
        expect(res.status).toHaveBeenCalledWith(401);
    });

    it('devrait générer un secret A2F et un QR Code', async () => {
        await controller.generate2FA(req, res);
        expect(controller.userRepo.updateTOTP).toHaveBeenCalledWith(42, 'SECRET123', 0);
        expect(res.json).toHaveBeenCalledWith({ secret: 'SECRET123', qrCodeImage: 'data:image/png;base64,123' });
    });

    it('devrait activer l\'A2F si le jeton est valide', async () => {
        req.body = { token: '123456' };
        verify.mockReturnValue({ valid: true });

        await controller.enable2FA(req, res);
        expect(controller.userRepo.updateTOTP).toHaveBeenCalledWith(42, 'SECRET123', 1);
        expect(res.json).toHaveBeenCalledWith({ success: true });
    });

    it('devrait rejeter l\'activation de l\'A2F si le jeton est invalide', async () => {
        req.body = { token: '000000' };
        verify.mockReturnValue({ valid: false });

        await controller.enable2FA(req, res);
        expect(res.status).toHaveBeenCalledWith(400);
    });

    it('devrait désactiver l\'A2F', async () => {
        await controller.disable2FA(req, res);
        expect(controller.userRepo.updateTOTP).toHaveBeenCalledWith(42, null, 0);
        expect(res.json).toHaveBeenCalledWith({ success: true });
    });

    it('devrait gérer les erreurs internes 500', async () => {
        controller.userRepo.getUserByIdForAuth.mockRejectedValue(new Error('Crash'));
        
        await controller.getSecurityStatus(req, res);
        expect(res.status).toHaveBeenCalledWith(500);
        
        await controller.updatePassword(req, res);
        expect(res.status).toHaveBeenCalledWith(500);
        
        await controller.generate2FA(req, res);
        expect(res.status).toHaveBeenCalledWith(500);
        
        await controller.enable2FA(req, res);
        expect(res.status).toHaveBeenCalledWith(500);
        
        // Test spécifique pour la désactivation
        controller.userRepo.getUserByIdForAuth.mockResolvedValue({ id: 42, password_hash: 'hash', totp_secret: 'SECRET123', is_totp_enabled: 0 });
        controller.userRepo.updateTOTP.mockRejectedValue(new Error('Crash'));
        await controller.disable2FA(req, res);
        expect(res.status).toHaveBeenCalledWith(500);
    });
});
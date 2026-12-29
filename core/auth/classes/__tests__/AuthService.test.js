const AuthService = require('../AuthService');
const bcrypt = require('bcrypt');
const { verify } = require('otplib');
const mailer = require('../../../utils/Mailer');

jest.mock('bcrypt', () => ({
    hash: jest.fn().mockResolvedValue('hashed_pwd'),
    compare: jest.fn()
}));
jest.mock('otplib', () => ({ verify: jest.fn() }));
jest.mock('../../../utils/Mailer', () => ({
    sendEmailVerification: jest.fn().mockResolvedValue(true),
    sendPasswordReset: jest.fn().mockResolvedValue(true)
}));

const mockUserRepoInstance = {
    purgeExpiredUnverifiedAccounts: jest.fn().mockResolvedValue(true),
    getUserByEmail: jest.fn(),
    createUser: jest.fn(),
    setVerificationToken: jest.fn().mockResolvedValue(true),
    verifyUserEmail: jest.fn(),
    getUserByUsername: jest.fn(),
    getUserById: jest.fn(),
    setResetToken: jest.fn().mockResolvedValue(true),
    getUserByResetToken: jest.fn(),
    updateUserPassword: jest.fn().mockResolvedValue(true),
    clearResetToken: jest.fn().mockResolvedValue(true),
    getUserPermissions: jest.fn()
};

jest.mock('../UserRepository', () => jest.fn(() => mockUserRepoInstance));

describe('AuthService - Sécurité A2F, Bannissement et Mots de passe', () => {
    let service;
    const originalAppBaseUrl = process.env.APP_BASE_URL;

    beforeEach(() => {
        jest.clearAllMocks();
        delete process.env.APP_BASE_URL;
        service = new AuthService({});
    });

    afterAll(() => {
        if (originalAppBaseUrl !== undefined) process.env.APP_BASE_URL = originalAppBaseUrl;
        else delete process.env.APP_BASE_URL;
    });

    describe('verifyTotp (otplib v13)', () => {
        it('devrait rejeter un code A2F invalide lorsque verify retourne { valid: false }', async () => {
            mockUserRepoInstance.getUserById.mockResolvedValue({
                id: 1,
                totp_secret: 'SECRET123',
                is_banned: 0
            });
            verify.mockResolvedValue({ valid: false, delta: null });

            await expect(service.verifyTotp(1, '000000')).rejects.toThrow('Code invalide.');
        });

        it('devrait valider un code A2F correct lorsque verify retourne { valid: true }', async () => {
            const user = { id: 1, totp_secret: 'SECRET123', is_banned: 0 };
            mockUserRepoInstance.getUserById.mockResolvedValue(user);
            verify.mockResolvedValue({ valid: true, delta: 0 });

            await expect(service.verifyTotp(1, '123456')).resolves.toEqual(user);
        });

        it('devrait bloquer un utilisateur suspendu lors de la validation A2F', async () => {
            mockUserRepoInstance.getUserById.mockResolvedValue({
                id: 1,
                totp_secret: 'SECRET123',
                is_banned: 1
            });

            await expect(service.verifyTotp(1, '123456')).rejects.toThrow('Votre compte a été suspendu.');
        });
    });

    describe('authenticateUser', () => {
        it('devrait bloquer la connexion d\'un compte banni', async () => {
            mockUserRepoInstance.getUserByUsername.mockResolvedValue({
                id: 2,
                password_hash: 'hash',
                is_verified: 1,
                is_banned: 1
            });
            bcrypt.compare.mockResolvedValue(true);

            await expect(service.authenticateUser('banned_user', 'secret')).rejects.toThrow('Votre compte a été suspendu.');
        });
    });

    describe('Protection Bcrypt 72 octets et APP_BASE_URL', () => {
        it('devrait rejeter les mots de passe vides ou dépassant 72 octets UTF-8', async () => {
            await expect(service.registerNewUser('u', 'u@test.com', '', 'localhost', 'http'))
                .rejects.toThrow('Mot de passe invalide');
            await expect(service.registerNewUser('u', 'u@test.com', 'a'.repeat(73), 'localhost', 'http'))
                .rejects.toThrow('Mot de passe invalide');
        });

        it('devrait prioriser APP_BASE_URL sur le header Host pour les liens sensibles', async () => {
            process.env.APP_BASE_URL = 'https://focal.app/';
            mockUserRepoInstance.getUserByEmail.mockResolvedValue({ id: 5, email: 'user@focal.app' });

            await service.processForgotPassword('user@focal.app', 'evil.attacker.tld', 'http');

            expect(mailer.sendPasswordReset).toHaveBeenCalledWith(
                'user@focal.app',
                expect.stringMatching(/^https:\/\/focal\.app\/login\?reset_token=/)
            );
        });
    });
});
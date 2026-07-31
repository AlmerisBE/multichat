const AuthController = require('../AuthController');
const bcrypt = require('bcrypt');
const { verify } = require('otplib');
const mailer = require('../../../utils/Mailer');

jest.mock('bcrypt');
jest.mock('otplib', () => ({ verify: jest.fn() }));
jest.mock('../../../utils/Mailer', () => ({
    sendEmailVerification: jest.fn(),
    sendPasswordReset: jest.fn()
}));

const mockAuthServiceInstance = {
    registerNewUser: jest.fn(),
    verifyEmailToken: jest.fn(),
    authenticateUser: jest.fn(),
    verifyTotp: jest.fn(),
    processForgotPassword: jest.fn(),
    processResetPassword: jest.fn(),
    getUserPermissions: jest.fn()
};

jest.mock('../AuthService', () => {
    return jest.fn(() => mockAuthServiceInstance);
});

describe('AuthController', () => {
    let controller;
    let context;
    let req;
    let res;

    beforeEach(() => {
        // ⚡ On crée un contexte complet
        context = {
            db: {},
            platforms: {
                initializeUserSession: jest.fn().mockResolvedValue(true)
            }
        };
        // ⚡ On l'injecte dans le contrôleur
        controller = new AuthController(context);
        
        req = {
            body: {},
            query: {},
            session: { save: jest.fn((cb) => cb()), cookie: {}, destroy: jest.fn((cb) => cb()) },
            headers: { host: 'localhost' },
            secure: false
        };
        res = {
            json: jest.fn(),
            status: jest.fn().mockReturnThis(),
            send: jest.fn(),
            redirect: jest.fn(),
            clearCookie: jest.fn()
        };
        jest.clearAllMocks();
    });

    describe('register', () => {
        it('devrait rejeter si email invalide', async () => {
            req.body = { email: 'invalid', username: 'test', password: 'pwd' };
            await controller.register(req, res);
            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.json).toHaveBeenCalledWith({ error: 'Une adresse email valide est requise.' });
        });

        it('devrait enregistrer un utilisateur et envoyer un email', async () => {
            req.body = { email: 'test@test.com', username: 'test', password: 'pwd' };
            mockAuthServiceInstance.registerNewUser.mockResolvedValue();

            await controller.register(req, res);

            expect(mockAuthServiceInstance.registerNewUser).toHaveBeenCalledWith('test', 'test@test.com', 'pwd', 'localhost', 'http');
            expect(res.json).toHaveBeenCalledWith({ success: true, message: 'Email de validation envoyé.' });
        });

        it('devrait gérer les erreurs de création (email déjà pris)', async () => {
            req.body = { email: 'test@test.com', username: 'test', password: 'pwd' };
            mockAuthServiceInstance.registerNewUser.mockRejectedValue(new Error("Ce nom d'utilisateur ou cet email est déjà pris."));

            await controller.register(req, res);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.json).toHaveBeenCalledWith({ error: "Ce nom d'utilisateur ou cet email est déjà pris." });
        });

        it('devrait bloquer les bots via honeypot', async () => {
            req.body = { website_url: 'http://bot.com', email: 'test@test.com' };
            await controller.register(req, res);
            expect(res.json).toHaveBeenCalledWith({ success: true, message: "OK" });
        });
    });

    describe('verifyEmail', () => {
        it('devrait valider l\'email', async () => {
            req.query.token = '123';
            mockAuthServiceInstance.verifyEmailToken.mockResolvedValue(1);

            await controller.verifyEmail(req, res);

            expect(res.redirect).toHaveBeenCalledWith('/login?verified=true');
        });

        it('devrait renvoyer une erreur si token invalide', async () => {
            req.query.token = '123';
            mockAuthServiceInstance.verifyEmailToken.mockResolvedValue(null);

            await controller.verifyEmail(req, res);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.send).toHaveBeenCalledWith("Ce lien d'activation est invalide ou a déjà été utilisé.");
        });

        it('devrait gérer les erreurs internes', async () => {
            req.query.token = '123';
            mockAuthServiceInstance.verifyEmailToken.mockRejectedValue(new Error('Err'));

            await controller.verifyEmail(req, res);

            expect(res.status).toHaveBeenCalledWith(500);
            expect(res.send).toHaveBeenCalledWith(expect.stringContaining('Erreur interne'));
        });
    });

    describe('login', () => {
        it('devrait logger l\'utilisateur', async () => {
            req.body = { username: 'test', password: 'pwd', remember: false };
            const mockUser = { id: 1, is_totp_enabled: 0 };
            mockAuthServiceInstance.authenticateUser.mockResolvedValue(mockUser);

            await controller.login(req, res);

            expect(req.session.userId).toBe(1);
            expect(context.platforms.initializeUserSession).toHaveBeenCalledWith(1);
            expect(res.json).toHaveBeenCalledWith({ success: true, requires2FA: false });
        });

        it('devrait demander la 2FA si activée', async () => {
            req.body = { username: 'test', password: 'pwd', remember: true };
            const mockUser = { id: 1, is_totp_enabled: 1 };
            mockAuthServiceInstance.authenticateUser.mockResolvedValue(mockUser);

            await controller.login(req, res);

            expect(req.session.pending2FAUserId).toBe(1);
            expect(req.session.rememberMe).toBe(true);
            expect(res.json).toHaveBeenCalledWith({ success: true, requires2FA: true });
        });

        it('devrait bloquer si non vérifié', async () => {
            req.body = { username: 'test', password: 'pwd' };
            mockAuthServiceInstance.authenticateUser.mockRejectedValue(new Error("Le compte n'est pas activé."));

            await controller.login(req, res);

            expect(res.status).toHaveBeenCalledWith(403);
            expect(res.json).toHaveBeenCalledWith({ error: expect.stringContaining("n'est pas activé") });
        });

        it('devrait renvoyer 401 si mauvais identifiants', async () => {
            req.body = { username: 'test', password: 'pwd' };
            mockAuthServiceInstance.authenticateUser.mockRejectedValue(new Error("Identifiants incorrects."));

            await controller.login(req, res);

            expect(res.status).toHaveBeenCalledWith(401);
            expect(res.json).toHaveBeenCalledWith({ error: "Identifiants incorrects." });
        });

        it('devrait renvoyer 500 sur erreur inattendue', async () => {
            mockAuthServiceInstance.authenticateUser.mockRejectedValue(new Error('Err500'));
            await controller.login(req, res);
            expect(res.status).toHaveBeenCalledWith(500);
        });
    });

    describe('login2fa', () => {
        it('devrait logger après succès 2FA', async () => {
            req.session.pending2FAUserId = 1;
            req.session.rememberMe = true;
            req.body = { token: '123456' };

            const mockUser = { id: 1 };
            mockAuthServiceInstance.verifyTotp.mockResolvedValue(mockUser);

            await controller.login2fa(req, res);

            expect(req.session.userId).toBe(1);
            expect(req.session.cookie.maxAge).toBeDefined();
            expect(req.session.pending2FAUserId).toBeUndefined();
            expect(context.platforms.initializeUserSession).toHaveBeenCalledWith(1);
            expect(res.json).toHaveBeenCalledWith({ success: true });
        });

        it('devrait bloquer si user invalide', async () => {
            req.session.pending2FAUserId = 1;
            mockAuthServiceInstance.verifyTotp.mockRejectedValue(new Error("Erreur de configuration A2F."));
            await controller.login2fa(req, res);
            expect(res.status).toHaveBeenCalledWith(400);
        });

        it('devrait bloquer code invalide', async () => {
            req.session.pending2FAUserId = 1;
            mockAuthServiceInstance.verifyTotp.mockRejectedValue(new Error("Code invalide."));
            await controller.login2fa(req, res);
            expect(res.status).toHaveBeenCalledWith(401);
        });

        it('devrait rejeter si session expirée', async () => {
            await controller.login2fa(req, res);
            expect(res.status).toHaveBeenCalledWith(401);
            expect(res.json).toHaveBeenCalledWith({ error: "Session expirée. Veuillez vous reconnecter." });
        });
    });

    describe('forgotPassword', () => {
        it('devrait envoyer email de réinitialisation', async () => {
            req.body = { email: 'test@test.com' };
            mockAuthServiceInstance.processForgotPassword.mockResolvedValue();

            await controller.forgotPassword(req, res);

            expect(mockAuthServiceInstance.processForgotPassword).toHaveBeenCalledWith('test@test.com', 'localhost', 'http');
            expect(res.json).toHaveBeenCalledWith({ success: true });
        });

        it('devrait renvoyer succes meme si email non trouvé', async () => {
            req.body = { email: 'test@test.com' };
            mockAuthServiceInstance.processForgotPassword.mockResolvedValue();
            await controller.forgotPassword(req, res);
            expect(res.json).toHaveBeenCalledWith({ success: true });
        });
    });

    describe('resetPassword', () => {
        it('devrait réinitialiser le mot de passe', async () => {
            req.body = { token: '123', password: 'new' };
            mockAuthServiceInstance.processResetPassword.mockResolvedValue();

            await controller.resetPassword(req, res);

            expect(mockAuthServiceInstance.processResetPassword).toHaveBeenCalledWith('123', 'new');
            expect(res.json).toHaveBeenCalledWith({ success: true });
        });

        it('devrait rejeter un token expiré', async () => {
            req.body = { token: '123', password: 'new' };
            mockAuthServiceInstance.processResetPassword.mockRejectedValue(new Error("Lien expiré ou invalide."));
            await controller.resetPassword(req, res);
            expect(res.status).toHaveBeenCalledWith(400);
        });
    });

    describe('getPermissions', () => {
        it('devrait renvoyer les perms', async () => {
            req.session.userId = 1;
            mockAuthServiceInstance.getUserPermissions.mockResolvedValue({ role_name: 'admin', permissions: ['*'] });

            await controller.getPermissions(req, res);

            expect(res.json).toHaveBeenCalledWith({ role_name: 'admin', permissions: ['*'] });
        });
    });

    describe('logout', () => {
        it('devrait détruire la session', () => {
            controller.logout(req, res);
            expect(req.session.destroy).toHaveBeenCalled();
            expect(res.clearCookie).toHaveBeenCalledWith('connect.sid');
            expect(res.json).toHaveBeenCalledWith({ success: true });
        });
    });
});

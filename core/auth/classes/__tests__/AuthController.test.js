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

describe('AuthController', () => {
    let controller;
    let context;
    let req;
    let res;

    beforeEach(() => {
        context = {
            db: {
                createUser: jest.fn(),
                setVerificationToken: jest.fn(),
                verifyUserEmail: jest.fn(),
                getUserByUsername: jest.fn(),
                getUserById: jest.fn(),
                getUserByEmail: jest.fn(),
                setResetToken: jest.fn(),
                getUserByResetToken: jest.fn(),
                updateUserPassword: jest.fn(),
                clearResetToken: jest.fn(),
                getUserPermissions: jest.fn()
            },
            platforms: {
                initializeUserSession: jest.fn()
            }
        };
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
            bcrypt.hash.mockResolvedValue('hashed');
            context.db.createUser.mockResolvedValue(1);

            await controller.register(req, res);

            expect(context.db.createUser).toHaveBeenCalledWith('test', 'test@test.com', 'hashed');
            expect(context.db.setVerificationToken).toHaveBeenCalled();
            expect(mailer.sendEmailVerification).toHaveBeenCalledWith('test@test.com', expect.stringContaining('/api/auth/verify-email?token='));
            expect(res.json).toHaveBeenCalledWith({ success: true, message: 'Email de validation envoyé.' });
        });

        it('devrait gérer les erreurs de création (email déjà pris)', async () => {
            req.body = { email: 'test@test.com', username: 'test', password: 'pwd' };
            context.db.createUser.mockRejectedValue(new Error('Duplicate'));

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
            context.db.verifyUserEmail.mockResolvedValue(1);

            await controller.verifyEmail(req, res);

            expect(res.redirect).toHaveBeenCalledWith('/login?verified=true');
        });

        it('devrait renvoyer une erreur si token invalide', async () => {
            req.query.token = '123';
            context.db.verifyUserEmail.mockResolvedValue(null);

            await controller.verifyEmail(req, res);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.send).toHaveBeenCalledWith("Ce lien d'activation est invalide ou a déjà été utilisé.");
        });
        
        it('devrait gérer les erreurs internes', async () => {
            req.query.token = '123';
            context.db.verifyUserEmail.mockRejectedValue(new Error('Err'));

            await controller.verifyEmail(req, res);

            expect(res.status).toHaveBeenCalledWith(500);
            expect(res.send).toHaveBeenCalledWith(expect.stringContaining('Erreur interne'));
        });
    });

    describe('login', () => {
        it('devrait logger l\'utilisateur', async () => {
            req.body = { username: 'test', password: 'pwd', remember: false };
            const mockUser = { id: 1, password_hash: 'hashed', is_verified: 1, is_totp_enabled: 0 };
            context.db.getUserByUsername.mockResolvedValue(mockUser);
            bcrypt.compare.mockResolvedValue(true);

            await controller.login(req, res);

            expect(req.session.userId).toBe(1);
            expect(context.platforms.initializeUserSession).toHaveBeenCalledWith(1);
            expect(res.json).toHaveBeenCalledWith({ success: true, requires2FA: false });
        });

        it('devrait demander la 2FA si activée', async () => {
            req.body = { username: 'test', password: 'pwd', remember: true };
            const mockUser = { id: 1, password_hash: 'hashed', is_verified: 1, is_totp_enabled: 1 };
            context.db.getUserByUsername.mockResolvedValue(mockUser);
            bcrypt.compare.mockResolvedValue(true);

            await controller.login(req, res);

            expect(req.session.pending2FAUserId).toBe(1);
            expect(req.session.rememberMe).toBe(true);
            expect(res.json).toHaveBeenCalledWith({ success: true, requires2FA: true });
        });

        it('devrait bloquer si non vérifié', async () => {
            req.body = { username: 'test', password: 'pwd' };
            const mockUser = { id: 1, password_hash: 'hashed', is_verified: 0 };
            context.db.getUserByUsername.mockResolvedValue(mockUser);
            bcrypt.compare.mockResolvedValue(true);

            await controller.login(req, res);

            expect(res.status).toHaveBeenCalledWith(403);
            expect(res.json).toHaveBeenCalledWith({ error: expect.stringContaining("n'est pas activé") });
        });

        it('devrait renvoyer 401 si mauvais identifiants', async () => {
            req.body = { username: 'test', password: 'pwd' };
            context.db.getUserByUsername.mockResolvedValue(null);

            await controller.login(req, res);

            expect(res.status).toHaveBeenCalledWith(401);
            expect(res.json).toHaveBeenCalledWith({ error: "Identifiants incorrects." });
        });
        
        it('devrait renvoyer 500 sur erreur inattendue', async () => {
            context.db.getUserByUsername.mockRejectedValue(new Error('Err500'));
            await controller.login(req, res);
            expect(res.status).toHaveBeenCalledWith(500);
        });
    });

    describe('login2fa', () => {
        it('devrait logger après succès 2FA', async () => {
            req.session.pending2FAUserId = 1;
            req.session.rememberMe = true;
            req.body = { token: '123456' };

            const mockUser = { id: 1, totp_secret: 'secret' };
            context.db.getUserById.mockResolvedValue(mockUser);
            verify.mockResolvedValue({ valid: true });

            await controller.login2fa(req, res);

            expect(req.session.userId).toBe(1);
            expect(req.session.cookie.maxAge).toBeDefined();
            expect(req.session.pending2FAUserId).toBeUndefined();
            expect(context.platforms.initializeUserSession).toHaveBeenCalledWith(1);
            expect(res.json).toHaveBeenCalledWith({ success: true });
        });
        
        it('devrait bloquer si user invalide', async () => {
            req.session.pending2FAUserId = 1;
            context.db.getUserById.mockResolvedValue(null);
            await controller.login2fa(req, res);
            expect(res.status).toHaveBeenCalledWith(400);
        });
        
        it('devrait bloquer code invalide', async () => {
            req.session.pending2FAUserId = 1;
            context.db.getUserById.mockResolvedValue({id:1, totp_secret: 'secret'});
            verify.mockResolvedValue({ valid: false });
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
            context.db.getUserByEmail.mockResolvedValue({ id: 1, email: 'test@test.com' });

            await controller.forgotPassword(req, res);

            expect(context.db.setResetToken).toHaveBeenCalled();
            expect(mailer.sendPasswordReset).toHaveBeenCalledWith('test@test.com', expect.stringContaining('/login?reset_token='));
            expect(res.json).toHaveBeenCalledWith({ success: true });
        });
        
        it('devrait renvoyer succes meme si email non trouvé', async () => {
            req.body = { email: 'test@test.com' };
            context.db.getUserByEmail.mockResolvedValue(null);
            await controller.forgotPassword(req, res);
            expect(res.json).toHaveBeenCalledWith({ success: true });
        });
    });

    describe('resetPassword', () => {
        it('devrait réinitialiser le mot de passe', async () => {
            req.body = { token: '123', password: 'new' };
            context.db.getUserByResetToken.mockResolvedValue({ id: 1 });
            bcrypt.hash.mockResolvedValue('newhashed');

            await controller.resetPassword(req, res);

            expect(context.db.updateUserPassword).toHaveBeenCalledWith(1, 'newhashed');
            expect(context.db.clearResetToken).toHaveBeenCalledWith(1);
            expect(res.json).toHaveBeenCalledWith({ success: true });
        });
        
        it('devrait rejeter un token expiré', async () => {
            req.body = { token: '123', password: 'new' };
            context.db.getUserByResetToken.mockResolvedValue(null);
            await controller.resetPassword(req, res);
            expect(res.status).toHaveBeenCalledWith(400);
        });
    });

    describe('getPermissions', () => {
        it('devrait renvoyer les perms', async () => {
            req.session.userId = 1;
            context.db.getUserPermissions.mockResolvedValue({ role_name: 'admin', permissions: ['*'] });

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

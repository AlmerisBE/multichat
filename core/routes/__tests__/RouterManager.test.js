const express = require('express');
const request = require('supertest');
const fs = require('fs');
const RouterManager = require('../RouterManager');

jest.mock('fs');
jest.mock('../../auth/authRoutes', () => jest.fn());
jest.mock('../../auth/rbac', () => jest.fn(() => (req, res, next) => next()));

jest.mock('../../utils/Logger', () => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn()
}));

describe('RouterManager - Cœur du routage', () => {
    let app;
    let mockContext;
    let manager;

    beforeEach(() => {
        mockContext = {
            moduleManager: { modules: [{ getManifest: () => ({ id: 'mod1' }) }], registerRoutes: jest.fn() },
            pluginManager: { plugins: [{ getManifest: () => [{ id: 'plug1' }] }], registerRoutes: jest.fn() }
        };

        app = express();
        // Middleware factice pour simuler une session
        app.use((req, res, next) => {
            req.session = req.headers['x-no-session'] ? null : { userId: 42 };
            next();
        });

        manager = new RouterManager(mockContext);
        app.use('/', manager.getRouter());
        jest.clearAllMocks();
    });

    it('devrait rediriger /login vers /home si déjà connecté', async () => {
        const res = await request(app).get('/login');
        expect(res.status).toBe(302);
        expect(res.header.location).toBe('/home');
    });

    it('devrait bloquer les routes protégées si non connecté', async () => {
        const res = await request(app).get('/api/app/manifest').set('x-no-session', 'true');
        expect(res.status).toBe(302);
        expect(res.header.location).toBe('/login');
    });

    it('devrait préserver la destination d\'un dock OBS via ?redirect= et rejeter les redirections ouvertes', async () => {
        const resLogin = await request(app).get('/login?redirect=%2Fchat%3Fobs%3Dtrue');
        expect(resLogin.status).toBe(302);
        expect(resLogin.header.location).toBe('/chat?obs=true');

        const resUnsafe = await request(app).get('/login?redirect=%2F%2Fevil.example.com');
        expect(resUnsafe.status).toBe(302);
        expect(resUnsafe.header.location).toBe('/home');
    });

    it('devrait générer le manifeste combiné (Core + Modules + Plugins)', async () => {
        const res = await request(app).get('/api/app/manifest');
        expect(res.status).toBe(200);
        // Utilisation de .some() pour être insensible à l'ordre exact du tableau
        expect(res.body.some(m => m.id === 'logout')).toBe(true);
        expect(res.body.some(m => m.id === 'mod1')).toBe(true);
        expect(res.body.some(m => m.id === 'plug1')).toBe(true);
    });

    it('devrait fusionner les fichiers de traduction (i18n)', async () => {
        fs.existsSync.mockReturnValue(true);
        fs.readFileSync.mockReturnValue(JSON.stringify({ hello: "bonjour" }));
        fs.readdirSync.mockReturnValue(['dummyFolder']);

        const res = await request(app).get('/api/locales/fr');
        expect(res.status).toBe(200);
        expect(res.body.hello).toBe("bonjour");
    });

    it('devrait retourner 404 si la langue est introuvable', async () => {
        fs.existsSync.mockReturnValue(false);
        const res = await request(app).get('/api/locales/xx');
        expect(res.status).toBe(404);
    });

    it('devrait gérer une erreur lors de la lecture d\'une page HTML', () => {
        fs.readFileSync.mockImplementation(() => { throw new Error('File not found'); });

        // ⚡ Utilisation correcte de "manager"
        const router = manager.getRouter();

        // On cible la route /login générée par le HtmlRenderer
        const loginRoute = router.stack.find(layer => layer.route && layer.route.path === '/login');
        const handler = loginRoute.route.stack[1].handle;

        const res = { status: jest.fn().mockReturnThis(), send: jest.fn(), locals: {} };
        handler({}, res);

        expect(res.status).toHaveBeenCalledWith(500);
    });
});
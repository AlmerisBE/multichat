const RouterManager = require('../RouterManager');
const fs = require('fs');
const path = require('path');
const express = require('express');

jest.mock('fs');
jest.mock('express', () => {
    const mockRouter = {
        get: jest.fn(),
        use: jest.fn(),
        post: jest.fn(),
        delete: jest.fn(),
        put: jest.fn()
    };
    return {
        Router: jest.fn(() => mockRouter),
        static: jest.fn(() => 'static_middleware')
    };
});
jest.mock('../../auth/authRoutes', () => jest.fn());
jest.mock('../../auth/rbac', () => jest.fn(() => (req, res, next) => next()));

describe('RouterManager', () => {
    let context;
    let manager;

    beforeEach(() => {
        context = {
            moduleManager: {
                registerRoutes: jest.fn(),
                modules: [{ getManifest: () => ({ id: 'mod1' }) }]
            },
            pluginManager: {
                registerRoutes: jest.fn(),
                plugins: [{ getManifest: () => [{ id: 'plug1' }, { id: 'plug2' }] }, { getManifest: () => null }]
            }
        };
        fs.existsSync.mockReturnValue(false);
        jest.clearAllMocks();
        jest.spyOn(Date, 'now').mockReturnValue(123456);

        manager = new RouterManager(context);
    });

    it('devrait instancier le RouterManager et enregistrer les routes', () => {
        const router = manager.getRouter();
        expect(express.Router).toHaveBeenCalled();
        expect(context.moduleManager.registerRoutes).toHaveBeenCalled();
        expect(context.pluginManager.registerRoutes).toHaveBeenCalled();
        expect(require('../../auth/authRoutes')).toHaveBeenCalled();

        expect(router.use).toHaveBeenCalledWith('/css', 'static_middleware');
        expect(router.use).toHaveBeenCalledWith('/js', 'static_middleware');
        expect(router.use).toHaveBeenCalledWith('/components', 'static_middleware');
        expect(router.use).toHaveBeenCalledWith('/fonts', 'static_middleware');
    });

    it('devrait vérifier l\'authentification', () => {
        const next = jest.fn();
        const res = { redirect: jest.fn() };
        
        manager._isAuthenticated({ session: { userId: 1 } }, res, next);
        expect(next).toHaveBeenCalled();

        manager._isAuthenticated({}, res, next);
        expect(res.redirect).toHaveBeenCalledWith('/login');
    });

    it('devrait rediriger si déjà authentifié', () => {
        const next = jest.fn();
        const res = { redirect: jest.fn() };
        
        manager._redirectIfAuthenticated({ session: { userId: 1 } }, res, next);
        expect(res.redirect).toHaveBeenCalledWith('/home');

        manager._redirectIfAuthenticated({}, res, next);
        expect(next).toHaveBeenCalled();
    });

    it('devrait retourner le manifeste fusionné sur /api/app/manifest', () => {
        const router = manager.getRouter();
        const manifestRoute = router.get.mock.calls.find(call => call[0] === '/api/app/manifest')[2];
        
        const res = { json: jest.fn() };
        manifestRoute({}, res);

        expect(res.json).toHaveBeenCalledWith([
            { id: 'home', name: 'Accueil', icon: '🏠', path: '/home', hideCard: true, category: 'root', order: 1 },
            { id: 'logout', name: 'Déconnexion', icon: '🚪', path: '#', hideCard: true, category: 'Mon compte', order: 3 },
            { id: 'mod1' },
            { id: 'plug1' },
            { id: 'plug2' }
        ]);
    });

    it('devrait retourner les locales fusionnées sur /api/locales/:lang', () => {
        const router = manager.getRouter();
        const localesRoute = router.get.mock.calls.find(call => call[0] === '/api/locales/:lang')[1];

        fs.existsSync.mockReturnValue(true);
        fs.readFileSync.mockImplementation((filePath) => {
            if (filePath.includes('core')) return '{"core": "text"}';
            if (filePath.includes('plugins')) return '{"plugin": "text"}';
            if (filePath.includes('platforms')) return '{"platform": "text"}';
            if (filePath.includes('modules')) return '{"module": "text"}';
            return '{}';
        });
        fs.readdirSync.mockReturnValue(['item1']);

        const req = { params: { lang: 'fr' } };
        const res = { json: jest.fn(), status: jest.fn().mockReturnThis() };

        localesRoute(req, res);

        expect(res.json).toHaveBeenCalled();
        const result = res.json.mock.calls[0][0];
        expect(result).toHaveProperty('plugin');
        expect(result).toHaveProperty('platform');
        expect(result).toHaveProperty('module');
    });

    it('devrait retourner 404 si la locale n\'existe pas', () => {
        const router = manager.getRouter();
        const localesRoute = router.get.mock.calls.find(call => call[0] === '/api/locales/:lang')[1];

        fs.existsSync.mockReturnValue(false);

        const req = { params: { lang: 'de' } };
        const res = { json: jest.fn(), status: jest.fn().mockReturnThis() };

        localesRoute(req, res);

        expect(res.status).toHaveBeenCalledWith(404);
        expect(res.json).toHaveBeenCalledWith({ error: "Langue introuvable" });
    });

    it('devrait gérer la vue /login avec injection de la version via _setupCoreRoutes', () => {
        const router = manager.getRouter();
        const loginRoute = router.get.mock.calls.find(call => call[0] === '/login')[2];

        fs.readFileSync.mockReturnValue('HTML ?v=APP_VERSION');
        
        const req = {};
        const res = { send: jest.fn(), locals: { appVersion: 123456 }, status: jest.fn().mockReturnThis() };

        loginRoute(req, res);

        expect(res.send).toHaveBeenCalledWith('HTML ?v=123456');
    });

    it('devrait gérer une erreur lors de la lecture d\'une page HTML', () => {
        const router = manager.getRouter();
        const homeRoute = router.get.mock.calls.find(call => call[0] === '/home')[2];

        fs.readFileSync.mockImplementation(() => { throw new Error('File not found'); });
        
        const req = {};
        const res = { send: jest.fn(), locals: { appVersion: 123456 }, status: jest.fn().mockReturnThis() };

        homeRoute(req, res);

        expect(res.status).toHaveBeenCalledWith(500);
        expect(res.send).toHaveBeenCalledWith('Erreur lors de la lecture du fichier HTML.');
    });
});

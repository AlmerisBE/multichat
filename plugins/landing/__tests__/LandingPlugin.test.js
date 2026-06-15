const request = require('supertest');
const express = require('express');
const LandingPlugin = require('../LandingPlugin');
const fs = require('fs');

jest.mock('fs');
jest.mock('../../../core/utils/Logger', () => ({ error: jest.fn() }));

describe('LandingPlugin - Vitrine et Accueil', () => {
    let app;
    let plugin;

    beforeEach(() => {
        app = express();
        plugin = new LandingPlugin({});
        const router = express.Router();
        plugin.registerRoutes(router, null, null);
        app.use(router);
    });

    it('devrait rediriger vers /home si l\'utilisateur est connecté', async () => {
        // Ajout d'un middleware qui simule une session active AVANT le routeur
        const appWithSession = express();
        appWithSession.use((req, res, next) => { req.session = { userId: 42 }; next(); });
        const router = express.Router();
        plugin.registerRoutes(router, null, null);
        appWithSession.use(router);

        const res = await request(appWithSession).get('/');
        expect(res.status).toBe(302);
        expect(res.header.location).toBe('/home');
    });

    it('devrait servir la vue HTML avec injection de version si non connecté', async () => {
        fs.readFileSync.mockReturnValue('Vitrine ?v=APP_VERSION');
        
        const appNoSession = express();
        appNoSession.use((req, res, next) => { res.locals = { appVersion: '999' }; next(); });
        const router = express.Router();
        plugin.registerRoutes(router, null, null);
        appNoSession.use(router);

        const res = await request(appNoSession).get('/');
        expect(res.status).toBe(200);
        expect(res.text).toBe('Vitrine ?v=999');
    });

    it('devrait gérer l\'erreur de chargement de la vue (500)', async () => {
        fs.readFileSync.mockImplementation(() => { throw new Error('Crash IO'); });
        
        const res = await request(app).get('/');
        expect(res.status).toBe(500);
        expect(res.text).toContain("Erreur de chargement");
    });
});
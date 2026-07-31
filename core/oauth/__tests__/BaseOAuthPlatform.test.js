const BaseOAuthPlatform = require('../BaseOAuthPlatform');
const express = require('express');
const request = require('supertest');

// 🤫 Mock du Logger pour une console propre
jest.mock('../../utils/Logger', () => ({
    info: jest.fn(), warn: jest.fn(), error: jest.fn()
}));

const PlatformRepository = require('../../platforms/classes/PlatformRepository');
jest.mock('../../platforms/classes/PlatformRepository');

// Fausse implémentation concrète pour tester la classe parente abstraite
class MockOAuthPlatform extends BaseOAuthPlatform {
    constructor(config, context) {
        super('mockplatform', config, context, {
            clientId: 'ID', clientSecret: 'SECRET',
            redirectUri: '/cb', authEndpoint: '/auth', tokenEndpoint: '/token'
        });
    }
    getAuthUrl() { return 'http://mock-auth-url.com'; }
    async handleCallback(code, userId) { return code === 'good_code'; }
}

describe('BaseOAuthPlatform - Gestionnaire de routage API', () => {
    let platform;
    let mockContext;
    let app;

    beforeEach(() => {
        mockContext = {
            db: {}
        };

        PlatformRepository.mockClear();
        platform = new MockOAuthPlatform({ useOAuth: true }, mockContext);
        jest.spyOn(platform, 'emit');

        // Création d'une application Express factice pour tester les routeurs imbriqués
        app = express();
        app.use((req, res, next) => { 
            req.session = { userId: 42 }; 
            next(); 
        });
        app.use('/auth/mockplatform', platform.router);
    });

    describe('Méthode loadUserCredentials', () => {
        it('devrait retourner true si des jetons valides sont chargés depuis la DB', async () => {
            const repoMock = PlatformRepository.mock.instances[0];
            repoMock.getTokens.mockResolvedValue({ access_token: 'valid', refresh_token: 'valid' });
            
            const result = await platform.loadUserCredentials(42);
            
            expect(repoMock.getTokens).toHaveBeenCalledWith(42, 'mockplatform');
            expect(result).toBe(true);
            expect(platform.tokens.access_token).toBe('valid');
        });

        it('devrait retourner false si la DB renvoie null', async () => {
            const repoMock = PlatformRepository.mock.instances[0];
            repoMock.getTokens.mockResolvedValue(null);
            const result = await platform.loadUserCredentials(42);
            expect(result).toBe(false);
        });
    });

    describe('Route /force (Déconnexion propre)', () => {
        it('devrait purger la BDD, émettre un signal de déconnexion et rediriger vers l\'URL OAuth', async () => {
            const repoMock = PlatformRepository.mock.instances[0];
            const res = await request(app).get('/auth/mockplatform/force');
            
            expect(repoMock.deleteTokens).toHaveBeenCalledWith(42, 'mockplatform');
            expect(platform.emit).toHaveBeenCalledWith('oauth_force_disconnect', 42);
            expect(res.status).toBe(302); // Redirection HTTP
            expect(res.header.location).toBe('http://mock-auth-url.com');
        });
    });

    describe('Route /callback (Retour d\'authentification)', () => {
        it('devrait émettre un événement de succès si le callback métier réussit', async () => {
            const res = await request(app).get('/auth/mockplatform/callback?code=good_code');
            
            expect(platform.emit).toHaveBeenCalledWith('oauth_success', 42);
            // La vraie route renvoie un fichier HTML de succès (code 200)
            expect(res.status).toBe(200); 
        });

        it('devrait renvoyer une erreur 400 si le callback métier échoue', async () => {
            const res = await request(app).get('/auth/mockplatform/callback?code=bad_code');
            
            expect(res.status).toBe(400);
            expect(res.text).toContain("Échec de l'authentification OAuth");
        });
    });
});
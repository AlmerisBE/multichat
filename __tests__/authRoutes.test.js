const express = require('express');
const request = require('supertest'); // L'outil magique pour tester des API sans réseau
const bcrypt = require('bcrypt');

const authRoutes = require('../core/auth/authRoutes');
const db = require('../core/database/DatabaseManager');

// 🛑 MOCK 1 : On coupe l'accès à la vraie base de données
jest.mock('../core/database/DatabaseManager', () => ({
    createUser: jest.fn(),
    getUserByUsername: jest.fn(),
}));

// 🛑 MOCK 2 : On court-circuite bcrypt pour que les tests soient exécutés en 1 milliseconde
jest.mock('bcrypt', () => ({
    hash: jest.fn(),
    compare: jest.fn(),
}));

describe('Routes API - Authentification (/api/auth)', () => {
    let app;
    let mockContext;

    beforeEach(() => {
        jest.clearAllMocks();

        // 1. On prépare notre faux "Context" Focal
        mockContext = {
            platforms: {
                initializeUserSession: jest.fn() // Espion pour vérifier si les plateformes démarrent
            }
        };

        // 2. On instancie un mini-serveur Express pur et vierge
        app = express();
        app.use(express.json());

        // 3. ⚡ INJECTION : On simule le SessionManager (express-session) avec un faux objet
        app.use((req, res, next) => {
            req.session = {
                cookie: {},
                save: jest.fn((cb) => cb()),       // Simule la sauvegarde réussie de la session
                destroy: jest.fn((cb) => cb())     // Simule la destruction réussie
            };
            next();
        });

        // 4. On branche nos routes sur cette mini-application
        const router = express.Router();
        
        // Faux middleware d'authentification pour les routes (inutile ici car les routes auth sont publiques)
        const mockIsAuth = (req, res, next) => next(); 
        
        authRoutes(router, mockContext, mockIsAuth);
        app.use(router);
    });

    describe('POST /api/auth/register', () => {
        it('devrait créer un utilisateur et renvoyer son ID', async () => {
            // Configuration de nos Mocks pour ce test spécifique
            bcrypt.hash.mockResolvedValue('hashed_secret');
            db.createUser.mockResolvedValue(42);

            const response = await request(app)
                .post('/api/auth/register')
                .send({ username: 'Almeris', password: 'password123' });

            // Vérifications
            expect(response.status).toBe(200);
            expect(response.body).toEqual({ success: true, message: "OK", id: 42 });
            expect(bcrypt.hash).toHaveBeenCalledWith('password123', 12);
            expect(db.createUser).toHaveBeenCalledWith('Almeris', 'hashed_secret');
        });

        it('devrait renvoyer une erreur 400 si la création échoue', async () => {
            db.createUser.mockRejectedValue(new Error('Doublon SQLite'));

            const response = await request(app)
                .post('/api/auth/register')
                .send({ username: 'Almeris', password: 'password123' });

            expect(response.status).toBe(400);
            expect(response.body).toEqual({ error: "Invalide." });
        });
    });

    describe('POST /api/auth/login', () => {
        it('devrait connecter l\'utilisateur, sauvegarder la session et initialiser les plateformes', async () => {
            const mockUser = { id: 1, username: 'almeris', password_hash: 'hashed_pw' };
            
            db.getUserByUsername.mockResolvedValue(mockUser);
            bcrypt.compare.mockResolvedValue(true); // Le mot de passe correspond !

            const response = await request(app)
                .post('/api/auth/login')
                .send({ username: 'almeris', password: 'good_password', remember: true });

            expect(response.status).toBe(200);
            expect(response.body).toEqual({ success: true });
            
            // On s'assure que le PlatformManager a bien reçu l'ordre d'allumer les machines Twitch/YouTube
            expect(mockContext.platforms.initializeUserSession).toHaveBeenCalledWith(1);
        });

        it('devrait renvoyer 401 si le mot de passe est incorrect', async () => {
            db.getUserByUsername.mockResolvedValue({ id: 1, password_hash: 'hashed_pw' });
            bcrypt.compare.mockResolvedValue(false); // ❌ Mot de passe erroné

            const response = await request(app)
                .post('/api/auth/login')
                .send({ username: 'almeris', password: 'wrong_password' });

            expect(response.status).toBe(401);
            expect(response.body).toEqual({ error: "Identifiants incorrects." });
            expect(mockContext.platforms.initializeUserSession).not.toHaveBeenCalled();
        });

        it('devrait renvoyer 401 si l\'utilisateur n\'existe pas', async () => {
            db.getUserByUsername.mockResolvedValue(null); // ❌ Utilisateur inconnu en base

            const response = await request(app)
                .post('/api/auth/login')
                .send({ username: 'ghost', password: 'password' });

            expect(response.status).toBe(401);
        });
    });

    describe('POST /api/auth/logout', () => {
        it('devrait détruire la session de l\'utilisateur', async () => {
            const response = await request(app).post('/api/auth/logout');

            expect(response.status).toBe(200);
            expect(response.body).toEqual({ success: true });
        });
    });
});
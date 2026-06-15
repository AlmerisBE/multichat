const request = require('supertest');
const express = require('express');
const authRoutes = require('../authRoutes'); 

// Mock des dépendances globales
const db = require('../../database/DatabaseManager');
const bcrypt = require('bcrypt');
const mailer = require('../../utils/Mailer');

// ⚡ NOUVEAU : Mock du Logger pour étouffer les logs asynchrones de l'auto-mock SQLite
jest.mock('../../utils/Logger', () => ({
    info: jest.fn(), warn: jest.fn(), error: jest.fn()
}));

jest.mock('../../database/DatabaseManager');
jest.mock('bcrypt');
jest.mock('../../utils/Mailer');

// Bouchonnage de otplib pour éviter la panique ESM/CommonJS de Jest
jest.mock('otplib', () => ({
    authenticator: {
        check: jest.fn(() => true),
        generateSecret: jest.fn(() => 'FAKESECRET123'),
        keyuri: jest.fn(() => 'otpauth://totp/Test')
    }
}));

describe("Routes API - Authentification (/api/auth)", () => {
    let app;
    let mockContext;

    beforeEach(() => {
        jest.clearAllMocks();

        const router = express.Router(); 

        app = express();
        app.use(express.json());

        app.use((req, res, next) => {
            req.session = {
                cookie: { maxAge: null },
                save: (cb) => cb ? cb() : null,
                destroy: (cb) => cb()
            };
            next();
        });

        mockContext = {
            db,
            platforms: {
                initializeUserSession: jest.fn().mockResolvedValue(true)
            }
        };

        authRoutes(router, mockContext, (req, res, next) => next());
        app.use(router);
    });

    describe("POST /api/auth/register", () => {
        it("devrait créer un utilisateur et renvoyer son ID", async () => {
            bcrypt.hash.mockResolvedValue('hashed_secret');
            db.createUser.mockResolvedValue(42);
            db.setVerificationToken.mockResolvedValue(true);
            mailer.sendEmailVerification.mockResolvedValue(true);

            const response = await request(app)
                .post('/api/auth/register')
                .send({ username: 'Almeris', email: 'admin@almeris.com', password: 'password123' });

            expect(response.status).toBe(200);
            expect(response.body).toEqual({ success: true, message: "Email de validation envoyé." });
            expect(bcrypt.hash).toHaveBeenCalledWith('password123', 12);
            expect(db.createUser).toHaveBeenCalledWith('Almeris', 'admin@almeris.com', 'hashed_secret');
        });

        it("devrait renvoyer une erreur 400 si la création échoue", async () => {
            bcrypt.hash.mockResolvedValue('hashed_secret');
            db.createUser.mockRejectedValue(new Error("Database error"));

            const response = await request(app)
                .post('/api/auth/register')
                .send({ username: 'Almeris', email: 'admin@almeris.com', password: 'password123' });

            expect(response.status).toBe(400);
            expect(response.body).toEqual({ error: "Ce nom d'utilisateur ou cet email est déjà pris." });
        });
    });

    describe("POST /api/auth/login", () => {
        it("devrait connecter l'utilisateur, sauvegarder la session et initialiser les plateformes", async () => {
            const mockUser = {
                id: 1,
                username: 'almeris',
                password_hash: 'hashed_password',
                is_verified: 1, 
                is_totp_enabled: 0
            };

            db.getUserByUsername.mockResolvedValue(mockUser);
            bcrypt.compare.mockResolvedValue(true);

            const response = await request(app)
                .post('/api/auth/login')
                .send({ username: 'almeris', password: 'good_password', remember: true });

            expect(response.status).toBe(200);
            expect(response.body).toEqual({ success: true, requires2FA: false });
            expect(mockContext.platforms.initializeUserSession).toHaveBeenCalledWith(1);
        });

        it("devrait renvoyer 401 si le mot de passe est incorrect", async () => {
            const mockUser = { id: 1, username: 'almeris', password_hash: 'hashed_password', is_verified: 1 };
            db.getUserByUsername.mockResolvedValue(mockUser);
            bcrypt.compare.mockResolvedValue(false);

            const response = await request(app)
                .post('/api/auth/login')
                .send({ username: 'almeris', password: 'wrong_password' });

            expect(response.status).toBe(401);
            expect(response.body).toEqual({ error: "Identifiants incorrects." });
        });

        it("devrait renvoyer 401 si l'utilisateur n'existe pas", async () => {
            db.getUserByUsername.mockResolvedValue(null);

            const response = await request(app)
                .post('/api/auth/login')
                .send({ username: 'ghost', password: 'any_password' });

            expect(response.status).toBe(401);
        });
    });

    describe("POST /api/auth/logout", () => {
        it("devrait détruire la session de l'utilisateur", async () => {
            const response = await request(app)
                .post('/api/auth/logout')
                .send();

            expect(response.status).toBe(200);
            expect(response.body).toEqual({ success: true });
        });
    });
});
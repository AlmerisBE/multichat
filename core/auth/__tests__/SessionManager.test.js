const SessionManager = require('../SessionManager');
const Logger = require('../../utils/Logger');

// 🛑 MOCK 1 : On empêche la création du fichier sessions.db et on simule un écouteur d'événements
jest.mock('connect-sqlite3', () => {
    return function() {
        return class MockSQLiteStore {
            constructor() {
                // express-session a besoin de cette méthode pour brancher ses écouteurs
                this.on = jest.fn(); 
            }
        };
    };
});

// 🤫 MOCK 2 : On remplace le vrai Logger par des espions
jest.mock('../../utils/Logger', () => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn()
}));

describe('SessionManager - Gestion du cycle de vie des utilisateurs', () => {
    let sessionManager;

    beforeEach(() => {
        // ⏳ PRISE DE CONTRÔLE DU TEMPS : On demande à Jest de simuler l'horloge
        jest.useFakeTimers();
        sessionManager = new SessionManager();
        jest.clearAllMocks();
    });

    afterEach(() => {
        // On nettoie les chronomètres et on rend le contrôle du temps à Node.js
        jest.clearAllTimers();
        jest.useRealTimers();
    });

    describe('createMiddleware()', () => {
        it('devrait retourner une fonction middleware Express valide', () => {
            const middleware = sessionManager.createMiddleware();
            // express-session renvoie toujours une fonction middleware classique : (req, res, next) => {}
            expect(typeof middleware).toBe('function');
        });
    });

    describe('handleUserInactive()', () => {
        it('devrait lancer un minuteur et exécuter le callback après 10 minutes', () => {
            const mockCallback = jest.fn(); // On crée un espion pour notre fonction de nettoyage
            const userId = 42;

            // 1. L'utilisateur ferme tous ses onglets
            sessionManager.handleUserInactive(userId, mockCallback);

            // Le timer doit être enregistré dans la Map
            expect(sessionManager.cleanupTimers.has(userId)).toBe(true);
            expect(mockCallback).not.toHaveBeenCalled();

            // 2. On fait avancer le temps artificiellement de 9 minutes
            jest.advanceTimersByTime(9 * 60 * 1000);
            
            // À 9 minutes, la purge ne doit toujours pas être lancée
            expect(mockCallback).not.toHaveBeenCalled();

            // 3. On avance le temps d'1 minute supplémentaire (Total = 10 min)
            jest.advanceTimersByTime(1 * 60 * 1000);

            // BOUM ! Le compte à rebours expire.
            // Le callback a dû être appelé avec le bon ID utilisateur
            expect(mockCallback).toHaveBeenCalledTimes(1);
            expect(mockCallback).toHaveBeenCalledWith(userId);

            // Le timer doit avoir été proprement supprimé de la mémoire
            expect(sessionManager.cleanupTimers.has(userId)).toBe(false);
        });
    });

    describe('handleUserActive()', () => {
        it('devrait annuler le minuteur de purge si l\'utilisateur revient avant l\'échéance', () => {
            const mockCallback = jest.fn();
            const userId = 84;

            // 1. L'utilisateur ferme la page
            sessionManager.handleUserInactive(userId, mockCallback);
            expect(sessionManager.cleanupTimers.has(userId)).toBe(true);

            // 2. 5 minutes s'écoulent...
            jest.advanceTimersByTime(5 * 60 * 1000);
            
            // 3. L'utilisateur rouvre un onglet ! (On appelle handleUserActive)
            sessionManager.handleUserActive(userId);

            // Le timer de purge doit être immédiatement annulé et détruit
            expect(sessionManager.cleanupTimers.has(userId)).toBe(false);

            // 4. On avance le temps au-delà de la limite fatidique des 10 minutes
            jest.advanceTimersByTime(6 * 60 * 1000);

            // SAUVÉ ! La purge mémoire n'a jamais été exécutée
            expect(mockCallback).not.toHaveBeenCalled();
            
            // On vérifie que le Logger a bien acté le retour
            expect(Logger.info).toHaveBeenCalledWith(expect.stringContaining('Annulation de la purge mémoire'));
        });
    });
});
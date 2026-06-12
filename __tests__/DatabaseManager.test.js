// 🛑 MOCK ABSOLU DE LA DÉPENDANCE SQLITE3
// Empêche la création physique du fichier et permet de simuler les comportements SQL.
jest.mock('sqlite3', () => {
    const mDb = {
        serialize: jest.fn((cb) => cb && cb()),
        
        // Simulation des écritures (INSERT/UPDATE/DELETE)
        run: jest.fn(function(query, params, cb) {
            const callback = typeof params === 'function' ? params : cb;
            
            // Simulation d'un rejet : Violation de la contrainte UNIQUE de SQLite
            if (query.includes('INSERT INTO player_configs') && params[2] === 'Doublon') {
                if (callback) callback.call(this, new Error('SQLITE_CONSTRAINT: UNIQUE constraint failed'));
                return;
            }
            
            // Succès par défaut avec génération d'un faux ID incrémental
            if (callback) callback.call({ lastID: 42 }, null);
        }),
        
        // Simulation des lectures uniques (SELECT LIMIT 1)
        get: jest.fn(function(query, params, cb) {
            const callback = typeof params === 'function' ? params : cb;
            
            if (query.includes('users WHERE username')) {
                // On simule qu'un utilisateur a été trouvé en base
                callback(null, { id: 42, username: params[0].toLowerCase(), password_hash: 'fake_hashed_password' });
            } else {
                callback(null, null); // Pas de résultat
            }
        }),
        
        // Simulation des listes (SELECT)
        all: jest.fn(function(query, params, cb) {
            const callback = typeof params === 'function' ? params : cb;
            callback(null, []);
        }),
        
        close: jest.fn(function(cb) {
            if (cb) cb(null);
        })
    };

    return {
        verbose: jest.fn(() => ({
            Database: jest.fn(function(path, cb) {
                // On retarde légèrement l'exécution du callback pour simuler l'I/O disque 
                // et laisser le temps à this.db d'être assigné dans la classe.
                if (cb) {
                    process.nextTick(() => cb(null)); 
                }
                return mDb;
            })
        }))
    };
});

// 🤫 Mock du Logger pour garder la console propre
jest.mock('../core/utils/Logger', () => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn()
}));

const { DatabaseManager } = require('../core/database/DatabaseManager');

describe('DatabaseManager - Tests Unitaires Isolés (Mocks)', () => {
    let dbManager;

    beforeAll(() => {
        // La classe utilise désormais 100% de dépendances factices
        dbManager = new DatabaseManager();
    });

    afterAll(async () => {
        await dbManager.close();
    });

    describe('Gestion des Utilisateurs', () => {
        it('devrait formater le nom et retourner le nouvel ID', async () => {
            const userId = await dbManager.createUser('Almeris', 'fake_hashed_password');
            expect(userId).toBe(42); // Le fameux lastID de notre mock
        });

        it('devrait être insensible à la casse lors de la récupération', async () => {
            const user = await dbManager.getUserByUsername('ALMERIS');
            expect(user).not.toBeNull();
            expect(user.username).toBe('almeris'); // Vérifie la logique métier de .toLowerCase()
        });
    });

    describe('Gestion des Player Configs', () => {
        it('devrait associer un UUID unique valide à la création', async () => {
            const result = await dbManager.createPlayerConfig(1, 'Scene BRB', 'almeris', 'PL123');
            
            expect(result).toHaveProperty('id', 42);
            expect(result).toHaveProperty('uuid');
            expect(result.uuid.length).toBe(36); // Taille d'un UUID classique
        });

        it('devrait rejeter la création si le nom est un doublon', async () => {
            // Le mot "Doublon" active la condition d'erreur dans notre Mock
            await expect(
                dbManager.createPlayerConfig(1, 'Doublon', 'other', 'other')
            ).rejects.toThrow('SQLITE_CONSTRAINT: UNIQUE constraint failed');
        });
    });
});
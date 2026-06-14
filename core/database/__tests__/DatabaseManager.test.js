// 🛑 MOCK ABSOLU DE LA DÉPENDANCE SQLITE3
jest.mock('sqlite3', () => {
    const mDb = {
        serialize: jest.fn((cb) => cb && cb()),
        
        run: jest.fn(function(query, params, cb) {
            const callback = typeof params === 'function' ? params : cb;
            if (query.includes('INSERT INTO player_configs') && params[2] === 'Doublon') {
                if (callback) callback.call(this, new Error('SQLITE_CONSTRAINT: UNIQUE constraint failed'));
                return;
            }
            if (callback) callback.call({ lastID: 42 }, null);
        }),
        
        get: jest.fn(function(query, params, cb) {
            const callback = typeof params === 'function' ? params : cb;
            
            if (query.includes('users WHERE username')) {
                callback(null, { id: 42, username: params[0].toLowerCase(), password_hash: 'fake_hashed_password' });
            } 
            // ⚡ NOUVEAU : Interception de la récupération des bots
            else if (query.includes('ignored_bots')) {
                callback(null, { ignored_bots: '["nightbot", "moobot"]' });
            } 
            else {
                callback(null, null);
            }
        }),
        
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
                if (cb) process.nextTick(() => cb(null)); 
                return mDb;
            })
        }))
    };
});

// Mock du Logger
jest.mock('../../utils/Logger', () => ({
    info: jest.fn(), warn: jest.fn(), error: jest.fn()
}));

const { DatabaseManager } = require('../DatabaseManager');

describe('DatabaseManager - Tests Unitaires Isolés (Mocks)', () => {
    let dbManager;
    // ⚡ ISOLATION DES LOGS ASYNCHRONES POST-TESTS
    const originalLog = console.log;

    beforeAll(() => {
        // Si Jest a terminé, on ignore silencieusement les logs résiduels de SQLite
        console.log = (...args) => {
            try { originalLog(...args); } catch (e) {}
        };
        dbManager = new DatabaseManager();
    });

    afterAll(async () => {
        // Clôture propre des descripteurs de fichiers SQLite pour libérer la pile Jest
        if (dbManager) {
            await dbManager.close();
        }
        
        // Purge finale de la file d'attente des microtasks de la boucle d'événements
        await new Promise(resolve => setImmediate(resolve));
        
        // Restauration propre de la console
        console.log = originalLog;
    });

    describe('Gestion des Utilisateurs', () => {
        it('devrait formater le nom et retourner le nouvel ID', async () => {
            const userId = await dbManager.createUser('Almeris', 'fake_hashed_password');
            expect(userId).toBe(42); 
        });

        it('devrait être insensible à la casse lors de la récupération', async () => {
            const user = await dbManager.getUserByUsername('ALMERIS');
            expect(user).not.toBeNull();
            expect(user.username).toBe('almeris'); 
        });
    });

    describe('Gestion des Player Configs', () => {
        it('devrait associer un UUID unique valide à la création', async () => {
            const result = await dbManager.createPlayerConfig(1, 'Scene BRB', 'almeris', 'PL123');
            expect(result).toHaveProperty('id', 42);
            expect(result.uuid.length).toBe(36); 
        });

        it('devrait rejeter la création si le nom est un doublon', async () => {
            await expect(
                dbManager.createPlayerConfig(1, 'Doublon', 'other', 'other')
            ).rejects.toThrow('SQLITE_CONSTRAINT: UNIQUE constraint failed');
        });
    });

    // ⚡ NOUVEAU BLOC : Gestion des sessions et bots
    describe('Gestion Analytique (Sessions & Bots)', () => {
        it('devrait récupérer la liste des bots ignorés', async () => {
            const bots = await dbManager.getUserBots(1);
            expect(bots).toEqual(['nightbot', 'moobot']);
        });

        it('devrait retourner un tableau vide si la liste des bots est vide/corrompue', async () => {
            // Remplacement temporaire du mock pour ce test spécifique
            const originalGet = dbManager.db.get;
            dbManager.db.get = jest.fn((q, p, cb) => cb(null, { ignored_bots: null }));
            
            const bots = await dbManager.getUserBots(2);
            expect(bots).toEqual([]);
            
            dbManager.db.get = originalGet; // Restauration du mock
        });

        it('devrait mettre à jour la liste des bots de l\'utilisateur', async () => {
            const result = await dbManager.updateUserBots(1, ['newbot']);
            expect(result).toBe(true);
        });

        it('devrait supprimer une session de stream', async () => {
            const result = await dbManager.deleteStreamSession(99, 1);
            expect(result).toBe(true);
        });
    });
});
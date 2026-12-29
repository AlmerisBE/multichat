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

    it('devrait instancier correctement le singleton SQLite', () => {
        expect(dbManager).toBeDefined();
        expect(dbManager.db).toBeDefined();
    });
});
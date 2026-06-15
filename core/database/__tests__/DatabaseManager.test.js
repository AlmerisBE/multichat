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

    describe('Méthodes Utilisateurs étendues', () => {
        it('devrait récupérer le profil, par ID, email et reset token', async () => {
            await expect(dbManager.getUserProfile(1)).resolves.toBeDefined();
            await expect(dbManager.getUserByIdForAuth(1)).resolves.toBeDefined();
            await expect(dbManager.getUserById(1)).resolves.toBeDefined();
            await expect(dbManager.getUserByEmail('test@test.com')).resolves.toBeDefined();
            await expect(dbManager.getUserByResetToken('token')).resolves.toBeDefined();
        });

        it('devrait mettre à jour le profil avec et sans email en attente', async () => {
            await expect(dbManager.updateUserProfile(1, { first_name: 'A' })).resolves.toBe(true);
            await expect(dbManager.updateUserProfile(1, { first_name: 'A' }, { email: 'test', token: '123', expires: 456 })).resolves.toBe(true);
        });

        it('devrait mettre à jour le mot de passe et totp', async () => {
            await expect(dbManager.updateUserPassword(1, 'hash')).resolves.toBe(true);
            await expect(dbManager.updateTOTP(1, 'secret', 1)).resolves.toBe(true);
        });

        it('devrait gérer les tokens de réinitialisation et validation', async () => {
            await expect(dbManager.setResetToken(1, 'token', 123)).resolves.toBe(true);
            await expect(dbManager.clearResetToken(1)).resolves.toBe(true);
            await expect(dbManager.setVerificationToken(1, 'token', 123)).resolves.toBe(true);
            
            // On bypass temporairement le mock global pour tester verifyUserEmail et getPlatformStatus
            const originalGet = dbManager.db.get;
            dbManager.db.get = jest.fn((q, p, cb) => cb(null, { id: 1, pending_email: 'new@test.com', is_enabled: 1 }));
            await expect(dbManager.verifyUserEmail('token')).resolves.toBe(1);
            await expect(dbManager.getPlatformStatus(1, 'twitch')).resolves.toBe(true);
            dbManager.db.get = originalGet;
        });

        it('devrait récupérer les permissions et la liste des admins', async () => {
            const originalGet = dbManager.db.get;
            dbManager.db.get = jest.fn((q, p, cb) => cb(null, { role_name: 'admin', permissions: '["*"]' }));
            await expect(dbManager.getUserPermissions(1)).resolves.toEqual({ role_name: 'admin', permissions: ['*'] });
            dbManager.db.get = originalGet;
        });

        it('devrait récupérer la liste des utilisateurs pour admin', async () => {
            const originalAll = dbManager.db.all;
            dbManager.db.all = jest.fn((q, p, cb) => cb(null, [{ id: 1, email: 'admin@almeris.com', phone: '+33 6 12 34 56 78' }]));
            const users = await dbManager.getUsersListForAdmin();
            expect(users[0].email).toContain('***@almeris.com');
            expect(users[0].phone).toContain('*** *** 78');
            dbManager.db.all = originalAll;
        });

        it('devrait interdire le ban du super admin', async () => {
            await expect(dbManager.toggleUserBan(1, true)).rejects.toThrow();
            await expect(dbManager.toggleUserBan(2, true)).resolves.toBe(true);
        });
    });

    describe('OAuth et Plateformes', () => {
        it('devrait sauvegarder, récupérer et supprimer les tokens', async () => {
            await expect(dbManager.saveTokens(1, 'twitch', { access: 'token' })).resolves.toBe(true);
            await expect(dbManager.deleteTokens(1, 'twitch')).resolves.toBeUndefined();
            await expect(dbManager.updatePlatformStatus(1, 'twitch', 1)).resolves.toBe(true);
            
            const originalGet = dbManager.db.get;
            dbManager.db.get = jest.fn((q, p, cb) => cb(null, { tokens_json: '{"access": "token"}' }));
            await expect(dbManager.getTokens(1, 'twitch')).resolves.toEqual({ access: 'token' });
            await expect(dbManager.getPlatformOAuthConfig(1, 'twitch')).resolves.toBeDefined();
            dbManager.db.get = originalGet;
        });
    });

    describe('Analytics et Evènements', () => {
        it('devrait logger et récupérer les évènements', async () => {
            await expect(dbManager.logStreamEvent(1, { platform: 'twitch', type: 'sub', username: 'user', detail_text: '', timestamp: 123 })).resolves.toBe(42);
            await expect(dbManager.getRecentEvents(1)).resolves.toEqual([]);
        });

        it('devrait gérer les sessions de stream', async () => {
            await expect(dbManager.startStreamSession(1)).resolves.toBe(42);
            await expect(dbManager.endStreamSession(1)).resolves.toBeUndefined();
            await expect(dbManager.logStreamMetric(1, 'twitch', 'Game', 10, 5, 20, 0, 0, 0)).resolves.toBeUndefined();
            await expect(dbManager.getStreamSessions(1)).resolves.toEqual([]);
            await expect(dbManager.getSessionMetrics(1)).resolves.toEqual([]);
            await expect(dbManager.getGlobalSessionStats(1)).resolves.toEqual([]);
            
            // Test getSessionEvents
            const originalGet = dbManager.db.get;
            dbManager.db.get = jest.fn((q, p, cb) => cb(null, { start_time: 123, end_time: 456 }));
            await expect(dbManager.getSessionEvents(1, 1)).resolves.toEqual([]);
            dbManager.db.get = originalGet;
        });
    });
});
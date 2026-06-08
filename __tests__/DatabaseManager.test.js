const { DatabaseManager } = require('../core/database/DatabaseManager');

describe('DatabaseManager - Opérations SQLite', () => {
    let db;

    // Avant tous les tests, on instancie une DB éphémère en RAM
    beforeAll((done) => {
        db = new DatabaseManager(':memory:');
        // On laisse 100ms à SQLite pour créer les tables (via _initTables)
        setTimeout(done, 100); 
    });

    // On ferme proprement la connexion après les tests
    afterAll(async () => {
        await db.close();
    });

    describe('Gestion des Utilisateurs', () => {
        it('devrait créer un nouvel utilisateur et le récupérer', async () => {
            const userId = await db.createUser('Almeris', 'fake_hashed_password');
            expect(userId).toBeGreaterThan(0);

            const user = await db.getUserByUsername('Almeris');
            expect(user).not.toBeNull();
            expect(user.username).toBe('almeris'); // Vérifie le toLowerCase()
            expect(user.password_hash).toBe('fake_hashed_password');
        });

        it('devrait être insensible à la casse lors de la récupération', async () => {
            const user = await db.getUserByUsername('ALMERIS');
            expect(user.username).toBe('almeris');
        });
    });

    describe('Gestion des Player Configs', () => {
        it('devrait créer une config player avec un UUID valide', async () => {
            // L'utilisateur 1 a été créé dans le test précédent
            const result = await db.createPlayerConfig(1, 'Scene BRB', 'almeris', 'PL123');
            
            expect(result).toHaveProperty('id');
            expect(result).toHaveProperty('uuid');
            expect(result.uuid.length).toBe(36); // Taille standard d'un UUID v4
        });

        it('devrait empêcher la création de doublons de noms pour un même utilisateur', async () => {
            await expect(
                db.createPlayerConfig(1, 'Scene BRB', 'other', 'other')
            ).rejects.toThrow(); // L'erreur UNIQUE constraint de SQLite doit être levée
        });
    });
});
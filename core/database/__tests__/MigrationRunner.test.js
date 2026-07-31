const MigrationRunner = require('../MigrationRunner');
const Logger = require('../../utils/Logger');
const fs = require('fs');

// 🤫 Mock du système de fichiers et du Logger
jest.mock('fs');
jest.mock('../../utils/Logger', () => ({
    info: jest.fn(),
    error: jest.fn()
}));

describe('MigrationRunner - Tolérance aux pannes SQLite', () => {
    let dbManagerMock;
    let runner;

    beforeEach(() => {
        // Mock générique du DatabaseManager
        dbManagerMock = {
            run: jest.fn().mockResolvedValue(),
            get: jest.fn().mockResolvedValue(null) // Par défaut : la migration n'a jamais été exécutée
        };
        runner = new MigrationRunner(dbManagerMock);
        
        jest.clearAllMocks();
        
        // ⚡ On empêche process.exit de tuer la suite de tests Jest en cas de crash
        jest.spyOn(process, 'exit').mockImplementation(() => {});
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('devrait initialiser la table de suivi _migrations au démarrage', async () => {
        fs.existsSync.mockReturnValue(false); // On simule un dossier vide pour ce test
        
        await runner.run();
        
        expect(dbManagerMock.run).toHaveBeenCalledWith(
            expect.stringContaining('CREATE TABLE IF NOT EXISTS _migrations'),
            [] // ⚡ L'ajout de ce tableau vide est obligatoire pour Jest
        );
    });

    it('devrait stopper brutalement le serveur (process.exit) si la table de suivi ne peut pas être créée', async () => {
        dbManagerMock.run.mockRejectedValueOnce(new Error('Disque plein ou BDD verrouillée'));
        
        await runner.run();
        
        expect(Logger.error).toHaveBeenCalledWith(
            '[DB-CRITICAL] Échec du moteur de migration :', 
            'Disque plein ou BDD verrouillée'
        );
        expect(process.exit).toHaveBeenCalledWith(1);
    });

    it('ne devrait pas rejouer une migration déjà existante en base', async () => {
        // On simule qu'une migration est trouvée dans le dossier Core
        fs.existsSync.mockImplementation((dir) => dir.includes('migrations'));
        fs.readdirSync.mockReturnValue(['001_initial_schema.js']);
        
        // On simule que la requête SELECT trouve déjà la migration en base
        dbManagerMock.get.mockResolvedValue({ name: '001_initial_schema.js' });

        await runner.run();

        // On s'assure qu'aucune transaction métier (BEGIN/COMMIT) n'a été ouverte
        expect(dbManagerMock.run).not.toHaveBeenCalledWith('BEGIN TRANSACTION');
        expect(Logger.info).toHaveBeenCalledWith('[DB] Base de données synchronisée et à jour.');
    });
});
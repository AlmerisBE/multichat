const ManifestBuilder = require('../ManifestBuilder');

describe('ManifestBuilder', () => {
    it('devrait combiner le manifeste de base avec ceux des modules et plugins', () => {
        // Création d'un faux contexte (Mock)
        const mockContext = {
            moduleManager: {
                modules: [
                    { getManifest: () => ({ id: 'module1', order: 2 }) },
                    { getManifest: () => null } // Module sans interface
                ]
            },
            pluginManager: {
                plugins: [
                    { getManifest: () => [{ id: 'plugin1_a' }, { id: 'plugin1_b' }] } // Plugin renvoyant un tableau
                ]
            }
        };

        const builder = new ManifestBuilder(mockContext);
        const result = builder.build();

        // Vérifications
        expect(result).toHaveLength(4); // 1 (logout natif) + 1 (module1) + 2 (plugin1)
        expect(result[0].id).toBe('logout'); // Le bouton de déconnexion doit toujours être le premier inséré
        expect(result[1].id).toBe('module1');
        expect(result[2].id).toBe('plugin1_a');
        expect(result[3].id).toBe('plugin1_b');
    });
});
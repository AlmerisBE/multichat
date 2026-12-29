const LocaleBuilder = require('../LocaleBuilder');
const fs = require('fs');
const path = require('path');

jest.mock('fs');

describe('LocaleBuilder', () => {
    let builder;

    beforeEach(() => {
        jest.spyOn(console, 'error').mockImplementation(() => {});
        jest.clearAllMocks();
        builder = new LocaleBuilder('/fake/root');
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('devrait fusionner profondément (deepMerge) deux objets JSON', () => {
        const target = { nav: { link_home: "Accueil" }, global: { error: "Erreur" } };
        const source = { nav: { link_chat: "Chat" }, newSection: { test: "Oui" } };

        const result = builder._deepMerge(target, source);

        // Les clés existantes ne doivent pas être écrasées si la source apporte de nouvelles sous-clés
        expect(result.nav.link_home).toBe("Accueil");
        expect(result.nav.link_chat).toBe("Chat");
        expect(result.global.error).toBe("Erreur");
        expect(result.newSection.test).toBe("Oui");
    });

    it('devrait ignorer les fichiers manquants ou invalides sans crasher', () => {
        // Simule un dossier existant mais un fichier JSON corrompu
        fs.existsSync.mockReturnValue(true);
        fs.readdirSync.mockReturnValue(['fakeModule']);
        fs.readFileSync.mockReturnValue('{ invalid_json: ');

        const result = builder.build('fr');
        expect(result).toEqual({}); // Le processus va au bout et renvoie un objet vide
    });

    it('devrait agréger les fichiers Core, Modules, Plugins et Plateformes', () => {
        fs.existsSync.mockReturnValue(true);
        fs.readdirSync.mockReturnValue(['folderA']);

        // Simule la lecture de fichiers valides
        fs.readFileSync.mockImplementation((filePath) => {
            if (filePath.includes('public')) return '{"core": true}';
            if (filePath.includes('plugins')) return '{"plugin": true}';
            return '{}';
        });

        const result = builder.build('fr');
        expect(result.core).toBe(true);
        expect(result.plugin).toBe(true);
    });
});
const HtmlRenderer = require('../HtmlRenderer');
const fs = require('fs');
const Logger = require('../Logger');

jest.mock('fs');
jest.mock('../Logger', () => ({ error: jest.fn() }));

describe('HtmlRenderer', () => {
    let res;

    beforeEach(() => {
        res = {
            locals: { appVersion: 'v999' },
            send: jest.fn(),
            status: jest.fn().mockReturnThis()
        };
        jest.clearAllMocks();
    });

    it('serve() devrait lire le fichier, injecter la version et envoyer le HTML', () => {
        fs.readFileSync.mockReturnValue('<html><script src="test.js?v=APP_VERSION"></script></html>');

        HtmlRenderer.serve(res, '/fake/path.html');

        expect(fs.readFileSync).toHaveBeenCalledWith('/fake/path.html', 'utf8');
        expect(res.send).toHaveBeenCalledWith('<html><script src="test.js?v=v999"></script></html>');
    });

    it('serve() devrait utiliser un fallback Date.now() si appVersion est absent', () => {
        res.locals = {}; // Pas d'appVersion défini
        fs.readFileSync.mockReturnValue('?v=APP_VERSION');

        HtmlRenderer.serve(res, '/fake/path.html');

        // On vérifie que APP_VERSION a bien été remplacé par des chiffres (timestamp)
        expect(res.send).toHaveBeenCalledWith(expect.stringMatching(/\?v=\d+/));
    });

    it('serve() devrait intercepter une erreur de lecture (500) et logguer', () => {
        fs.readFileSync.mockImplementation(() => { throw new Error('Crash IO'); });

        HtmlRenderer.serve(res, '/fake/path.html');

        expect(Logger.error).toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(500);
        expect(res.send).toHaveBeenCalledWith(expect.any(String));
    });

    it('generate() devrait retourner un middleware Express valide', () => {
        fs.readFileSync.mockReturnValue('ok');

        const middleware = HtmlRenderer.generate('/fake.html');
        expect(typeof middleware).toBe('function');

        // Exécution du middleware généré
        middleware({}, res);
        expect(res.send).toHaveBeenCalledWith('ok');
    });
});
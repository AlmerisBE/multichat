const ViewersController = require('../classes/ViewersController');

describe('ViewersController', () => {
    it('devrait envoyer le fichier HTML', () => {
        const controller = new ViewersController({});
        const res = { sendFile: jest.fn() };
        controller.renderViewersPage({}, res);
        expect(res.sendFile).toHaveBeenCalled();
    });
});
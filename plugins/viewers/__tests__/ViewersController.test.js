const ViewersController = require('../classes/ViewersController');

describe('ViewersController', () => {
    it('devrait envoyer le fichier HTML', () => {
        const controller = new ViewersController({});

        const res = {
            status: jest.fn().mockReturnThis(),
            send: jest.fn(),
            locals: {}
        };
        controller.renderViewersPage({}, res);
        expect(res.send).toHaveBeenCalled();
    });
});
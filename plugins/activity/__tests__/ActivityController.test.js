const ActivityController = require('../classes/ActivityController');

describe('ActivityController', () => {
    it('devrait envoyer le fichier HTML', () => {
        const controller = new ActivityController({});

        const res = {
            status: jest.fn().mockReturnThis(),
            send: jest.fn()
        };
        controller.renderActivityPage({}, res);
        expect(res.send).toHaveBeenCalled();
    });
});
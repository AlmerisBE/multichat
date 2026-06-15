const ActivityController = require('../classes/ActivityController');

describe('ActivityController', () => {
    it('devrait envoyer le fichier HTML', () => {
        const controller = new ActivityController({});
        const res = { sendFile: jest.fn() };
        controller.renderActivityPage({}, res);
        expect(res.sendFile).toHaveBeenCalled();
    });
});
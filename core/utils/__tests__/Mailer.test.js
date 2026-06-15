const nodemailer = require('nodemailer');
const fs = require('fs');

// 1. Mocks des modules natifs et npm
jest.mock('nodemailer');
jest.mock('fs');

// 2. Mock du Logger
jest.mock('../Logger', () => ({
    info: jest.fn(), error: jest.fn()
}));

const Mailer = require('../Mailer');

describe('Mailer - Module d\'envoi SMTP', () => {
    let mockSendMail;

    beforeEach(() => {
        jest.clearAllMocks();
        
        // On configure Nodemailer pour simuler une fonction sendMail réussie
        mockSendMail = jest.fn().mockResolvedValue(true);
        nodemailer.createTransport.mockReturnValue({ sendMail: mockSendMail });
        
        // On simule que le fichier de traduction locale existe et on retourne du faux JSON
        fs.existsSync.mockReturnValue(true);
        fs.readFileSync.mockReturnValue(JSON.stringify({
            mail: {
                reset_title: "Titre Test",
                reset_subject: "Sujet Test"
            }
        }));

        // On réinitialise l'instance singleton pour appliquer nos mocks
        Mailer.transporter = nodemailer.createTransport();
    });

    it('devrait formater et envoyer un email de réinitialisation de mot de passe', async () => {
        await Mailer.sendPasswordReset('user@focal.com', 'https://focal.local/reset');

        expect(mockSendMail).toHaveBeenCalledTimes(1);
        const mailArgs = mockSendMail.mock.calls[0][0];
        
        expect(mailArgs.to).toBe('user@focal.com');
        expect(mailArgs.subject).toBe('Sujet Test');
        expect(mailArgs.html).toContain('Titre Test'); // Vérifie l'injection dans le wrapper HTML
    });

    it('devrait formater et envoyer un email de vérification', async () => {
        // Adaptation du mock de lecture pour la vérification
        fs.readFileSync.mockReturnValue(JSON.stringify({
            mail: { verify_subject: "Activation", verify_title: "Bienvenue" }
        }));

        await Mailer.sendEmailVerification('new@focal.com', 'https://focal.local/verify');

        expect(mockSendMail).toHaveBeenCalledTimes(1);
        const mailArgs = mockSendMail.mock.calls[0][0];
        
        expect(mailArgs.to).toBe('new@focal.com');
        expect(mailArgs.subject).toBe('Activation');
        expect(mailArgs.html).toContain('Bienvenue');
    });
});
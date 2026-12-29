const nodemailer = require('nodemailer');
const Logger = require('./Logger');
const EmailTemplateEngine = require('./EmailTemplateEngine'); // ⚡ Injection du moteur

class Mailer {
    constructor() {
        this.transporter = nodemailer.createTransport({
            host: process.env.SMTP_HOST || 'smtp.ethereal.email',
            port: process.env.SMTP_PORT || 587,
            secure: process.env.SMTP_SECURE === 'true',
            auth: {
                user: process.env.SMTP_USER,
                pass: process.env.SMTP_PASS,
            },
        });
    }

    /**
     * ✉️ ENVOI : Réinitialisation de mot de passe
     */
    async sendPasswordReset(toEmail, resetLink) {
        // ⚡ Le Mailer délègue la construction du contenu
        const template = EmailTemplateEngine.buildPasswordReset(resetLink);

        try {
            await this.transporter.sendMail({
                from: `"Focal Almeris" <${process.env.SMTP_FROM || 'no-reply@focal.local'}>`,
                to: toEmail,
                subject: template.subject,
                text: template.text,
                html: template.html
            });
            Logger.info(`[MAILER] Email de réinitialisation envoyé à ${toEmail}`);
        } catch (error) {
            Logger.error(`[MAILER] Échec envoi reset mail :`, error.message);
            throw error;
        }
    }

    /**
     * ✉️ ENVOI : Validation de l'adresse email (Inscription)
     */
    async sendEmailVerification(toEmail, verificationLink) {
        // ⚡ Le Mailer délègue la construction du contenu
        const template = EmailTemplateEngine.buildEmailVerification(verificationLink);

        try {
            await this.transporter.sendMail({
                from: `"Focal Almeris" <${process.env.SMTP_FROM || 'no-reply@focal.local'}>`,
                to: toEmail,
                subject: template.subject,
                text: template.text,
                html: template.html
            });
            Logger.info(`[MAILER] Email d'activation envoyé à ${toEmail}`);
        } catch (error) {
            Logger.error(`[MAILER] Échec envoi validation mail :`, error.message);
            throw error;
        }
    }
}

module.exports = new Mailer();
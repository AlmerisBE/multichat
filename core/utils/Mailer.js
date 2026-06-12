const nodemailer = require('nodemailer');
const Logger = require('./Logger');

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
     * 📐 DESIGN SYSTEM EMAIL : Wrapper HTML agnostique et premium aux couleurs de Focal
     * @private
     */
    _getEmailWrapper(title, content) {
        return `
            <!DOCTYPE html>
            <html>
            <head>
                <meta charset="UTF-8">
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <style>
                    body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #1a0522; margin: 0; padding: 0; -webkit-font-smoothing: antialiased; }
                    .container { max-width: 560px; margin: 40px auto; background-color: #2e0a37; border-radius: 12px; border: 1px solid rgba(255,255,255,0.08); overflow: hidden; box-shadow: 0 15px 40px rgba(0,0,0,0.5); }
                    .header { background: linear-gradient(135deg, #521262 0%, #2e0a37 100%); padding: 35px 20px; text-align: center; border-bottom: 3px solid #9a22b8; }
                    .header h1 { margin: 0; color: #ffffff; font-size: 26px; letter-spacing: 1.5px; text-transform: uppercase; font-weight: 800; }
                    .content { padding: 40px 35px; color: #e6e6e6; line-height: 1.6; font-size: 15px; }
                    .content h2 { color: #00ffcc; font-size: 19px; margin-top: 0; margin-bottom: 20px; text-transform: uppercase; letter-spacing: 0.5px; }
                    .btn-container { text-align: center; margin: 35px 0; }
                    .btn { display: inline-block; padding: 14px 28px; background-color: #9a22b8; color: #ffffff !important; text-decoration: none; border-radius: 6px; font-weight: bold; text-transform: uppercase; font-size: 13px; letter-spacing: 0.5px; box-shadow: 0 4px 15px rgba(154, 34, 184, 0.4); }
                    .footer { background-color: rgba(0, 0, 0, 0.2); padding: 25px 20px; text-align: center; font-size: 11px; color: rgba(255, 255, 255, 0.35); border-top: 1px solid rgba(255, 255, 255, 0.04); line-height: 1.5; }
                </style>
            </head>
            <body>
                <div class="container">
                    <div class="header">
                        <h1>Focal Almeris</h1>
                    </div>
                    <div class="content">
                        <h2>${title}</h2>
                        ${content}
                    </div>
                    <div class="footer">
                        Cet email a été envoyé de manière automatique par la console de supervision Focal.<br>
                        &copy; 2026 Almeris Multichat — Protocole de communication sécurisé.
                    </div>
                </div>
            </body>
            </html>
        `;
    }

    /**
     * ✉️ ENVOI : Réinitialisation de mot de passe
     */
    async sendPasswordReset(toEmail, resetLink) {
        const content = `
            <p>Bonjour,</p>
            <p>Une demande de réinitialisation de mot de passe a été initiée pour votre compte administrateur Focal.</p>
            <p>Pour configurer vos nouvelles clés d'authentification et restaurer vos accès, veuillez cliquer sur le bouton ci-dessous :</p>
            <div class="btn-container">
                <a href="${resetLink}" class="btn">Réinitialiser le mot de passe</a>
            </div>
            <p style="font-size: 13px; color: rgba(255,255,255,0.4); font-style: italic;">Ce lien de secours est éphémère et expirera automatiquement dans 1 heure.</p>
            <p>Si vous n'êtes pas à l'origine de cette action, votre compte reste en parfaite sécurité. Vous pouvez ignorer ce message.</p>
        `;
        const html = this._getEmailWrapper('Restauration des accès', content);

        try {
            await this.transporter.sendMail({
                from: `"Focal Almeris" <${process.env.SMTP_FROM || 'no-reply@focal.local'}>`,
                to: toEmail,
                subject: '🔑 Réinitialisation de votre mot de passe Focal',
                text: `Bonjour, veuillez réinitialiser votre mot de passe via ce lien : ${resetLink}`,
                html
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
        const content = `
            <p>Bonjour et bienvenue dans l'écosystème Focal,</p>
            <p>Votre compte administrateur a été pré-enregistré avec succès. Pour finaliser la création de votre espace et activer les protocoles d'agrégation, vous devez valider votre adresse email.</p>
            <div class="btn-container">
                <a href="${verificationLink}" class="btn">Activer mon compte</a>
            </div>
            <p>Une fois l'activation validée, vous pourrez accéder au HUB pour connecter vos canaux de diffusion Twitch et YouTube Live.</p>
        `;
        const html = this._getEmailWrapper('Activation de votre console', content);

        try {
            await this.transporter.sendMail({
                from: `"Focal Almeris" <${process.env.SMTP_FROM || 'no-reply@focal.local'}>`,
                to: toEmail,
                subject: '✨ Activation de votre compte Focal Almeris',
                text: `Bonjour, veuillez valider votre compte en visitant ce lien : ${verificationLink}`,
                html
            });
            Logger.info(`[MAILER] Email d'activation envoyé à ${toEmail}`);
        } catch (error) {
            Logger.error(`[MAILER] Échec envoi validation mail :`, error.message);
            throw error;
        }
    }
}

module.exports = new Mailer();
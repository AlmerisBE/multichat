const fs = require('fs');
const path = require('path');
const Logger = require('./Logger');

class EmailTemplateEngine {
    /**
     * Charge dynamiquement le dictionnaire de traduction pour les e-mails
     */
    static getLocale(lang = 'fr') {
        try {
            const localePath = path.join(__dirname, '../../public/locales', `${lang}.json`);
            if (fs.existsSync(localePath)) {
                return JSON.parse(fs.readFileSync(localePath, 'utf8')).mail;
            }
        } catch (e) {
            Logger.error("[TEMPLATE-ENGINE] Impossible de charger le dictionnaire :", e.message);
        }
        return null;
    }

    /**
     * Wrapper HTML aux couleurs de Focal
     */
    static buildWrapper(title, content, t) {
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
                        ${t.footer_automated}<br>
                        ${t.footer_copyright}
                    </div>
                </div>
            </body>
            </html>
        `;
    }

    static buildPasswordReset(resetLink) {
        const t = this.getLocale();
        const content = `
            <p>${t.reset_p1}</p>
            <p>${t.reset_p2}</p>
            <p>${t.reset_p3}</p>
            <div class="btn-container">
                <a href="${resetLink}" class="btn">${t.reset_btn}</a>
            </div>
            <p style="font-size: 13px; color: rgba(255,255,255,0.4); font-style: italic;">${t.reset_expires}</p>
            <p>${t.reset_p4}</p>
        `;
        return {
            subject: t.reset_subject,
            text: `${t.reset_p1} ${resetLink}`,
            html: this.buildWrapper(t.reset_title, content, t)
        };
    }

    static buildEmailVerification(verificationLink) {
        const t = this.getLocale();
        const content = `
            <p>${t.verify_p1}</p>
            <p>${t.verify_p2}</p>
            <div class="btn-container">
                <a href="${verificationLink}" class="btn">${t.verify_btn}</a>
            </div>
            <p>${t.verify_p3}</p>
        `;
        return {
            subject: t.verify_subject,
            text: `${t.verify_p1} ${verificationLink}`,
            html: this.buildWrapper(t.verify_title, content, t)
        };
    }
}

module.exports = EmailTemplateEngine;
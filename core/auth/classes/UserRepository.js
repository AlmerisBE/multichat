class UserRepository {
    constructor(dbManager) {
        this.db = dbManager;
    }

    async createUser(username, email, passwordHash) {
        const cleanUsername = username.toLowerCase().trim();
        const cleanEmail = email.toLowerCase().trim();
        const result = await this.db.run(`INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)`, [cleanUsername, cleanEmail, passwordHash]);
        return result.lastID;
    }

    /**
     * Supprime définitivement les comptes non vérifiés dont le token a expiré.
     * Permet de libérer les adresses e-mails bloquées.
     */
    async purgeExpiredUnverifiedAccounts() {
        const now = Date.now();
        // On cible spécifiquement les comptes non validés avec une date d'expiration dépassée
        await this.db.run(
            `DELETE FROM users WHERE is_verified = 0 AND verification_expires IS NOT NULL AND verification_expires < ?`,
            [now]
        );
        return true;
    }

    async getUserByUsername(username) {
        const cleanUsername = username.toLowerCase().trim();
        return await this.db.get(`SELECT * FROM users WHERE username = ? COLLATE NOCASE`, [cleanUsername]);
    }

    async getUserProfile(userId) {
        return await this.db.get(`SELECT id, username, first_name, last_name, email, phone, avatar, created_at FROM users WHERE id = ?`, [userId]);
    }

    async getUserByIdForAuth(userId) {
        return await this.db.get(`SELECT * FROM users WHERE id = ?`, [userId]);
    }

    async updateUserProfile(userId, profile, pendingEmailConfig = null) {
        let query = `UPDATE users SET first_name = ?, last_name = ?, phone = ?, avatar = ?`;
        let params = [profile.first_name || '', profile.last_name || '', profile.phone || '', profile.avatar || ''];

        if (pendingEmailConfig) {
            query += `, pending_email = ?, verification_token = ?, verification_expires = ?`;
            params.push(pendingEmailConfig.email, pendingEmailConfig.token, pendingEmailConfig.expires);
        }

        query += ` WHERE id = ?`;
        params.push(userId);

        await this.db.run(query, params);
        return true;
    }

    async updateUserPassword(userId, newPasswordHash) {
        await this.db.run(`UPDATE users SET password_hash = ? WHERE id = ?`, [newPasswordHash, userId]);
        return true;
    }

    async getUserById(userId) {
        return await this.db.get(`SELECT * FROM users WHERE id = ?`, [userId]);
    }

    async updateTOTP(userId, secret, isEnabled) {
        await this.db.run(`UPDATE users SET totp_secret = ?, is_totp_enabled = ? WHERE id = ?`, [secret, isEnabled, userId]);
        return true;
    }

    async getUserByEmail(email) {
        const cleanEmail = email.toLowerCase().trim();
        return await this.db.get(`SELECT * FROM users WHERE email = ?`, [cleanEmail]);
    }

    async getUserByResetToken(token) {
        const now = Date.now();
        return await this.db.get(`SELECT * FROM users WHERE reset_token = ? AND reset_expires > ?`, [token, now]);
    }

    async setResetToken(userId, token, expiry) {
        await this.db.run(`UPDATE users SET reset_token = ?, reset_expires = ? WHERE id = ?`, [token, expiry, userId]);
        return true;
    }

    async clearResetToken(userId) {
        await this.db.run(`UPDATE users SET reset_token = NULL, reset_expires = NULL WHERE id = ?`, [userId]);
        return true;
    }

    async setVerificationToken(userId, token, expiry = null) {
        await this.db.run(`UPDATE users SET verification_token = ?, verification_expires = ? WHERE id = ?`, [token, expiry, userId]);
        return true;
    }

    async verifyUserEmail(token) {
        const now = Date.now();
        const row = await this.db.get(`SELECT id, pending_email FROM users WHERE verification_token = ? AND (verification_expires IS NULL OR verification_expires > ?)`, [token, now]);

        if (!row) return null;

        let updateQuery = `UPDATE users SET is_verified = 1, verification_token = NULL, verification_expires = NULL`;
        let updateParams = [];

        if (row.pending_email) {
            updateQuery += `, email = ?, pending_email = NULL`;
            updateParams.push(row.pending_email);
        }

        updateQuery += ` WHERE id = ?`;
        updateParams.push(row.id);

        await this.db.run(updateQuery, updateParams);
        return row.id;
    }

    async getUserPermissions(userId) {
        const query = `
            SELECT u.is_banned, r.name as role_name, r.permissions
            FROM users u 
            JOIN roles r ON u.role_id = r.id 
            WHERE u.id = ?
        `;
        const row = await this.db.get(query, [userId]);
        if (!row) return { role_name: 'freemium', permissions: [] };

        try {
            row.permissions = JSON.parse(row.permissions);
        } catch (e) {
            row.permissions = [];
        }
        return row;
    }

    async getOrGenerateWidgetKey(userId) {
        let user = await this.db.get(`SELECT widget_key FROM users WHERE id = ?`, [userId]);
        if (user && user.widget_key) return user.widget_key;

        const crypto = require('crypto');
        const newKey = crypto.randomBytes(24).toString('hex');
        await this.db.run(`UPDATE users SET widget_key = ? WHERE id = ?`, [newKey, userId]);
        return newKey;
    }

    async regenerateWidgetKey(userId) {
        const crypto = require('crypto');
        const newKey = crypto.randomBytes(24).toString('hex');
        await this.db.run(`UPDATE users SET widget_key = ? WHERE id = ?`, [newKey, userId]);
        return newKey;
    }
}
module.exports = UserRepository;
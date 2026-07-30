class AdminUserRepository {
    constructor(dbManager) {
        this.db = dbManager;
    }

    async getUsersListForAdmin() {
        const query = `
            SELECT u.id, u.username, u.email, u.phone, u.is_banned, u.is_verified, u.created_at, u.role_id, r.name as role_name 
            FROM users u
            JOIN roles r ON u.role_id = r.id
            ORDER BY u.created_at DESC
        `;
        const rows = await this.db.all(query);

        return rows.map(user => {
            if (user.email) {
                const [name, domain] = user.email.split('@');
                user.email = name.length > 2 ? `${name.substring(0, 2)}***@${domain}` : `***@${domain}`;
            }
            if (user.phone) {
                user.phone = user.phone.length > 4 ? `${user.phone.substring(0, 4)} *** *** ${user.phone.slice(-2)}` : '***';
            }
            return user;
        });
    }

    async getRolesList() {
        return await this.db.all(`SELECT id, name FROM roles ORDER BY id ASC`);
    }

    async updateUserRole(targetUserId, roleId) {
        if (targetUserId === 1 || targetUserId === '1') throw new Error("Impossible de modifier le rôle du Super-Administrateur fondateur.");
        if (roleId === 1 || roleId === '1') throw new Error("Le rôle Super-Administrateur est unique et ne peut pas être attribué.");

        await this.db.run(`UPDATE users SET role_id = ? WHERE id = ?`, [roleId, targetUserId]);
        return true;
    }

    async verifyUserManually(targetUserId) {
        await this.db.run(`UPDATE users SET is_verified = 1 WHERE id = ?`, [targetUserId]);
        return true;
    }

    async deleteUser(targetUserId) {
        if (targetUserId === 1 || targetUserId === '1') throw new Error("Impossible de supprimer le Super-Administrateur système.");
        await this.db.run(`DELETE FROM users WHERE id = ?`, [targetUserId]);
        return true;
    }

    async toggleUserBan(targetUserId, banStatus) {
        if (targetUserId === 1 || targetUserId === '1') throw new Error("Impossible de bannir le Super-Administrateur système.");
        await this.db.run(`UPDATE users SET is_banned = ? WHERE id = ?`, [banStatus ? 1 : 0, targetUserId]);
        return true;
    }
}
module.exports = AdminUserRepository;
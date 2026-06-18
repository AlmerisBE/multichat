const AdminUserRepository = require('./AdminUserRepository');

class UsersController {
    constructor(context) {
        this.context = context;
        this.adminUserRepo = new AdminUserRepository(context.db);
    }

    async getUsers(req, res) {
        try {
            const users = await this.adminUserRepo.getUsersListForAdmin();
            res.json(users);
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    async toggleUserBan(req, res) {
        try {
            const targetId = req.params.id;
            const banStatus = req.body.is_banned === true;

            await this.adminUserRepo.toggleUserBan(targetId, banStatus);

            if (banStatus) {
                this.context.platforms.destroyUserSession(targetId);
            }

            res.json({ success: true, message: banStatus ? "Utilisateur banni." : "Utilisateur réhabilité." });
        } catch (e) { res.status(400).json({ error: e.message }); }
    }

    async verifyUser(req, res) {
        try {
            await this.adminUserRepo.verifyUserManually(req.params.id);
            res.json({ success: true, message: "Utilisateur validé manuellement." });
        } catch (e) { res.status(400).json({ error: e.message }); }
    }

    async deleteUser(req, res) {
        try {
            const targetId = req.params.id;
            await this.adminUserRepo.deleteUser(targetId);
            // On purge immédiatement la RAM de l'application
            this.context.platforms.destroyUserSession(targetId);
            res.json({ success: true, message: "Utilisateur supprimé définitivement." });
        } catch (e) { res.status(400).json({ error: e.message }); }
    }
}

module.exports = UsersController;
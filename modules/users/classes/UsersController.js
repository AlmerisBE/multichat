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
                this.context.onAirManager?.toggleState?.(Number(targetId) || targetId, false);
                this.context.platforms.destroyUserSession(targetId);
                this.context.sockets?.io?.in?.(`user_room_${targetId}`)?.disconnectSockets?.(true);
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
            // On purge immédiatement la RAM et les sockets actifs de l'application
            this.context.onAirManager?.toggleState?.(Number(targetId) || targetId, false);
            this.context.platforms.destroyUserSession(targetId);
            this.context.sockets?.io?.in?.(`user_room_${targetId}`)?.disconnectSockets?.(true);
            res.json({ success: true, message: "Utilisateur supprimé définitivement." });
        } catch (e) { res.status(400).json({ error: e.message }); }
    }

    async getRoles(req, res) {
        try {
            res.json(await this.adminUserRepo.getRolesList());
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    async updateUserRole(req, res) {
        try {
            await this.adminUserRepo.updateUserRole(req.params.id, req.body.role_id);
            // ⚡ Très important : On purge la session de l'utilisateur modifié 
            // pour forcer le système à recalculer ses droits à sa prochaine action.
            this.context.platforms.destroyUserSession(req.params.id);
            res.json({ success: true, message: "Le rôle de l'utilisateur a été mis à jour." });
        } catch (e) { res.status(400).json({ error: e.message }); }
    }
}

module.exports = UsersController;
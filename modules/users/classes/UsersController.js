class UsersController {
    constructor(context) {
        this.context = context;
        this.db = context.db;
    }

    async getUsers(req, res) {
        try {
            const users = await this.db.getUsersListForAdmin();
            res.json(users);
        } catch (e) { 
            res.status(500).json({ error: e.message }); 
        }
    }

    async toggleUserBan(req, res) {
        try {
            const targetId = req.params.id;
            const banStatus = req.body.is_banned === true;

            await this.db.toggleUserBan(targetId, banStatus);
            
            if (banStatus) {
                this.context.platforms.destroyUserSession(targetId);
            }

            res.json({ success: true, message: banStatus ? "Utilisateur banni." : "Utilisateur réhabilité." });
        } catch (e) { 
            res.status(400).json({ error: e.message }); 
        }
    }

    getManifest() {
        return { id: 'admin', name: 'Modération', icon: '👮', path: '/admin', hideCard: true, requiredPermission: 'view_users', category: 'Administration', order: 1 };
    }
}

module.exports = UsersController;
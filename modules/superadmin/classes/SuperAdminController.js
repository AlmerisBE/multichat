class SuperAdminController {
    constructor(context) {
        this.context = context;
        this.db = context.db;
    }

    async getRoles(req, res) {
        try {
            const rows = await this.db.all(`SELECT id, name, permissions FROM roles`);
            const processed = rows.map(r => {
                try { r.permissions = JSON.parse(r.permissions); } catch (e) { r.permissions = []; }
                return r;
            });
            res.json(processed);
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    async updateRolePermissions(req, res) {
        const roleId = req.params.id;
        const { permissions } = req.body;

        if (!Array.isArray(permissions)) return res.status(400).json({ error: "Format invalide." });
        if (roleId === '1' || roleId === 1) {
            return res.status(403).json({ error: "Le privilège système Super-Administrateur est inaltérable." });
        }

        try {
            const jsonString = JSON.stringify(permissions);
            await this.db.run(`UPDATE roles SET permissions = ? WHERE id = ?`, [jsonString, roleId]);
            res.json({ success: true });
        } catch (e) { res.status(500).json({ error: e.message }); }
    }
}

module.exports = SuperAdminController;
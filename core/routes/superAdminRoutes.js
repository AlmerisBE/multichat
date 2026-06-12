const db = require('../database/DatabaseManager');
const requirePermission = require('../auth/rbac');

module.exports = (router, context, isAuthenticated) => {
    // 1. Servir la page HTML (Réservé au Super-Admin avec l'étoile '*')
    router.get('/superadmin', isAuthenticated, requirePermission('*'), (req, res) => {
        const path = require('path');
        res.sendFile(path.join(__dirname, '../../public/superadmin.html'));
    });

    // 2. Récupérer tous les rôles et leurs permissions
    router.get('/api/superadmin/roles', isAuthenticated, requirePermission('*'), async (req, res) => {
        try {
            db.db.all(`SELECT id, name, permissions FROM roles`, [], (err, rows) => {
                if (err) return res.status(500).json({ error: err.message });
                const processed = rows.map(r => {
                    try { r.permissions = JSON.parse(r.permissions); } catch(e) { r.permissions = []; }
                    return r;
                });
                res.json(processed);
            });
        } catch (e) { res.status(500).json({ error: e.message }); }
    });

    // 3. Modifier les permissions d'un rôle
    router.put('/api/superadmin/roles/:id', isAuthenticated, requirePermission('*'), async (req, res) => {
        const roleId = req.params.id;
        const { permissions } = req.body;

        if (!Array.isArray(permissions)) return res.status(400).json({ error: "Format invalide." });

        // BLOCAGE : Interdire la modification du super-admin (id = 1)
        if (roleId === '1' || roleId === 1) {
            return res.status(403).json({ error: "Le privilège système Super-Administrateur est inaltérable." });
        }

        try {
            const jsonString = JSON.stringify(permissions);
            db.db.run(`UPDATE roles SET permissions = ? WHERE id = ?`, [jsonString, roleId], (err) => {
                if (err) return res.status(500).json({ error: err.message });
                res.json({ success: true });
            });
        } catch (e) { res.status(500).json({ error: e.message }); }
    });
};
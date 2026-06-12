const db = require('../database/DatabaseManager');
const requirePermission = require('../auth/rbac');
const path = require('path');

module.exports = (router, context, isAuthenticated) => {
    // 1. Servir la page HTML (Requiert la permission 'view_users')
    router.get('/admin', isAuthenticated, requirePermission('view_users'), (req, res) => {
        res.sendFile(path.join(__dirname, '../../public/admin.html'));
    });

    // 2. API : Récupérer la liste des utilisateurs masqués
    router.get('/api/admin/users', isAuthenticated, requirePermission('view_users'), async (req, res) => {
        try {
            const users = await db.getUsersListForAdmin();
            res.json(users);
        } catch (e) { 
            res.status(500).json({ error: e.message }); 
        }
    });

    // 3. API : Basculer le statut de bannissement (Requiert la permission 'ban_users')
    router.put('/api/admin/users/:id/ban', isAuthenticated, requirePermission('ban_users'), async (req, res) => {
        try {
            const targetId = req.params.id;
            const banStatus = req.body.is_banned === true; // true = banni, false = débanni

            await db.toggleUserBan(targetId, banStatus);
            
            // Si on bannit l'utilisateur, on détruit instantanément ses éventuelles connexions aux plateformes et on force la déconnexion
            if (banStatus) {
                context.platforms.destroyUserSession(targetId);
                // Note : Pour déconnecter totalement sa session HTTP, il faudrait utiliser un store Redis/SQLite avancé. 
                // Pour l'instant, son token API est invalidé, ce qui coupe déjà ses flux de données.
            }

            res.json({ success: true, message: banStatus ? "Utilisateur banni." : "Utilisateur réhabilité." });
        } catch (e) { 
            res.status(400).json({ error: e.message }); 
        }
    });
};
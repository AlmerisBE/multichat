const path = require('path');
const AdminController = require('./classes/AdminController');
const requirePermission = require('../auth/rbac');

module.exports = (router, context, isAuthenticated) => {
    // ⚡ On ne require plus requirePermission ici car il sera injecté par le RouterManager (comme dans les plugins)
    // Mais vu l'architecture actuelle de votre RouterManager pour les routes core, on va l'importer localement :
    const controller = new AdminController(context);

    router.get('/admin', isAuthenticated, requirePermission('view_users'), (req, res) => {
        res.sendFile(path.join(__dirname, '../../public/admin.html'));
    });

    router.get('/api/admin/users', isAuthenticated, requirePermission('view_users'), (req, res) => controller.getUsers(req, res));
    router.put('/api/admin/users/:id/ban', isAuthenticated, requirePermission('ban_users'), (req, res) => controller.toggleUserBan(req, res));
};
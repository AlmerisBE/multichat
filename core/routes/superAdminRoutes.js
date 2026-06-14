const path = require('path');
const SuperAdminController = require('./classes/SuperAdminController');
const requirePermission = require('../auth/rbac');

module.exports = (router, context, isAuthenticated) => {
    const controller = new SuperAdminController(context);

    router.get('/superadmin', isAuthenticated, requirePermission('*'), (req, res) => {
        res.sendFile(path.join(__dirname, '../../public/superadmin.html'));
    });

    router.get('/api/superadmin/roles', isAuthenticated, requirePermission('*'), (req, res) => controller.getRoles(req, res));
    router.put('/api/superadmin/roles/:id', isAuthenticated, requirePermission('*'), (req, res) => controller.updateRolePermissions(req, res));
};
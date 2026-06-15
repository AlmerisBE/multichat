const express = require('express');
const path = require('path');
const fs = require('fs');
const SuperAdminController = require('./classes/SuperAdminController');

class SuperadminModule {
    constructor(context) { this.context = context; }

    registerRoutes(router, isAuthenticated, requirePermission) {
        const controller = new SuperAdminController(this.context);
        router.use('/assets/superadmin', express.static(path.join(__dirname, 'public')));

        router.get('/superadmin', isAuthenticated, requirePermission('*'), (req, res) => {
            let content = fs.readFileSync(path.join(__dirname, 'public/superadmin.html'), 'utf8');
            content = content.replace(/\?v=APP_VERSION/g, `?v=${res.locals.appVersion || Date.now()}`);
            res.send(content);
        });

        router.get('/api/superadmin/roles', isAuthenticated, requirePermission('*'), (req, res) => controller.getRoles(req, res));
        router.put('/api/superadmin/roles/:id', isAuthenticated, requirePermission('*'), (req, res) => controller.updateRolePermissions(req, res));
    }

    getManifest() {
        return { id: 'superadmin', name: 'Rôles et autorisations', icon: '👑', path: '/superadmin', hideCard: true, requiredPermission: '*', category: 'Administration', order: 2 };
    }
}
module.exports = SuperadminModule;
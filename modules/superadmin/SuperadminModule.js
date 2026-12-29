const express = require('express');
const path = require('path');
const SuperAdminController = require('./classes/SuperAdminController');
const HtmlRenderer = require('../../core/utils/HtmlRenderer');

class SuperadminModule {
    constructor(context) { this.context = context; }

    registerRoutes(router, isAuthenticated, requirePermission) {
        const controller = new SuperAdminController(this.context);
        router.use('/assets/superadmin', express.static(path.join(__dirname, 'public')));

        router.get('/superadmin', isAuthenticated, requirePermission('*'), HtmlRenderer.generate(path.join(__dirname, 'public/superadmin.html')));

        router.get('/api/superadmin/roles', isAuthenticated, requirePermission('*'), (req, res) => controller.getRoles(req, res));
        router.put('/api/superadmin/roles/:id', isAuthenticated, requirePermission('*'), (req, res) => controller.updateRolePermissions(req, res));
    }

    getManifest() {
        return { id: 'superadmin', name: 'Rôles et autorisations', icon: '👑', path: '/superadmin', hideCard: true, requiredPermission: '*', category: 'Administration', actionText: 'superadmin.action_btn', categoryOrder: 90, order: 2 };
    }
}
module.exports = SuperadminModule;
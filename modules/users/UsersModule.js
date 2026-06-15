const express = require('express');
const path = require('path');
const UsersController = require('./classes/UsersController');
const HtmlRenderer = require('../../core/utils/HtmlRenderer');

class UsersModule {
    constructor(context) {
        this.context = context;
    }

    registerRoutes(router, isAuthenticated, requirePermission) {
        const controller = new UsersController(this.context);

        // 1. Montage du dossier public local du module
        router.use('/assets/users', express.static(path.join(__dirname, 'public')));

        // 2. Rendu de la vue HTML (avec injection de la version)
        router.get('/admin', isAuthenticated, requirePermission('view_users'), HtmlRenderer.generate(path.join(__dirname, 'public/users.html')));

        // 3. Routes de l'API REST
        router.get('/api/admin/users', isAuthenticated, requirePermission('view_users'), (req, res) => controller.getUsers(req, res));
        router.put('/api/admin/users/:id/ban', isAuthenticated, requirePermission('ban_users'), (req, res) => controller.toggleUserBan(req, res));
    }

    getManifest() {
        return {
            id: 'admin',
            name: 'Modération',
            icon: '👮',
            path: '/admin',
            hideCard: true,
            requiredPermission: 'view_users',
            category: 'Administration',
            order: 1
        };
    }
}

module.exports = UsersModule;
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

        router.use('/assets/users', express.static(path.join(__dirname, 'public')));

        router.get('/users', isAuthenticated, requirePermission('view_users'), HtmlRenderer.generate(path.join(__dirname, 'public/users.html')));
        router.get('/api/users', isAuthenticated, requirePermission('view_users'), (req, res) => controller.getUsers(req, res));
        router.put('/api/users/:id/ban', isAuthenticated, requirePermission('ban_users'), (req, res) => controller.toggleUserBan(req, res));
        router.put('/api/users/:id/verify', isAuthenticated, requirePermission('ban_users'), (req, res) => controller.verifyUser(req, res));
        router.delete('/api/users/:id', isAuthenticated, requirePermission('ban_users'), (req, res) => controller.deleteUser(req, res));

        router.get('/api/users/roles', isAuthenticated, requirePermission('view_users'), (req, res) => controller.getRoles(req, res));
        // L'attribution de rôle est une action critique, on exige le droit SuperAdmin ('*')
        router.put('/api/users/:id/role', isAuthenticated, requirePermission('*'), express.json(), (req, res) => controller.updateUserRole(req, res));

        router.get('/user-details/:id', isAuthenticated, requirePermission('view_users'), HtmlRenderer.generate(path.join(__dirname, 'public/user-details.html')));
        router.get('/api/users/:id/stats', isAuthenticated, requirePermission('view_users'), (req, res) => controller.getUserStats(req, res));
    }

    getManifest() {
        return {
            id: 'users',
            name: 'Modération',
            icon: '👮',
            path: '/users',
            hideCard: true,
            requiredPermission: 'view_users',
            category: 'Administration',
            actionText: 'users.action_btn',
            categoryOrder: 90,
            order: 1
        };
    }
}

module.exports = UsersModule;
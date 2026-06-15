const express = require('express');
const path = require('path');
const fs = require('fs');
const UsersController = require('./classes/UsersController');

class UsersModule {
    constructor(context) {
        this.context = context;
    }

    registerRoutes(router, isAuthenticated, requirePermission) {
        const controller = new UsersController(this.context);

        // 1. Montage du dossier public local du module
        router.use('/assets/users', express.static(path.join(__dirname, 'public')));

        // 2. Rendu de la vue HTML (avec injection de la version)
        router.get('/admin', isAuthenticated, requirePermission('view_users'), (req, res) => {
            try {
                let content = fs.readFileSync(path.join(__dirname, 'public/users.html'), 'utf8');
                content = content.replace(/\?v=APP_VERSION/g, `?v=${res.locals.appVersion || Date.now()}`);
                res.send(content);
            } catch (e) {
                res.status(500).send("Erreur de chargement du module Utilisateurs.");
            }
        });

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
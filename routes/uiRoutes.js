const express = require('express');
const path = require('path');

module.exports = (router, context, isAuthenticated) => {
    // Fichiers statiques
    router.use('/css', express.static(path.join(__dirname, '../public/css')));
    router.use('/js', express.static(path.join(__dirname, '../public/js')));
    router.use('/components', express.static(path.join(__dirname, '../public/components')));

    // Vues HTML
    router.get('/login', (req, res) => res.sendFile(path.join(__dirname, '../public/login.html')));
    router.get('/', isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/index.html')));
    router.get('/chat', isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/chat.html')));
    router.get('/users', isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/users.html')));
    router.get('/activity', isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/activity.html')));
    router.get('/player-admin', isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/player-admin.html')));
    router.get('/platforms', isAuthenticated, (req, res) => res.sendFile(path.join(__dirname, '../public/platforms.html')));
};
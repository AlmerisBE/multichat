module.exports = {
    up: async (run) => {
        // 1. Création de la table des rôles
        await run(`
            CREATE TABLE IF NOT EXISTS roles (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT UNIQUE NOT NULL,
                permissions TEXT DEFAULT '[]' -- Stockage JSON des droits
            )
        `);

        // 2. Injection des rôles par défaut
        await run(`INSERT INTO roles (id, name, permissions) VALUES (1, 'super-admin', '["*"]')`);
        await run(`INSERT INTO roles (id, name, permissions) VALUES (2, 'admin', '["view_users", "ban_users", "view_analytics"]')`);
        await run(`INSERT INTO roles (id, name, permissions) VALUES (3, 'vip', '["premium_features", "priority_support"]')`);
        await run(`INSERT INTO roles (id, name, permissions) VALUES (4, 'paid', '["premium_features"]')`);
        await run(`INSERT INTO roles (id, name, permissions) VALUES (5, 'freemium', '["basic_features"]')`);

        // 3. Modification de la table utilisateurs
        // On retire 'REFERENCES roles(id)' pour respecter les limitations du ALTER TABLE de SQLite
        await run(`ALTER TABLE users ADD COLUMN role_id INTEGER DEFAULT 5`);
        await run(`ALTER TABLE users ADD COLUMN is_banned INTEGER DEFAULT 0`);
        
        // 4. On passe le tout premier utilisateur créé en super-admin
        await run(`UPDATE users SET role_id = 1 WHERE id = 1`);
    }
};
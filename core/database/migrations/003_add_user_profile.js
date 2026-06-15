module.exports = {
    up: async (run) => {
        // SQLite ne permet d'ajouter qu'une seule colonne par requête ALTER TABLE
        await run(`ALTER TABLE users ADD COLUMN first_name TEXT DEFAULT ''`);
        await run(`ALTER TABLE users ADD COLUMN last_name TEXT DEFAULT ''`);
        await run(`ALTER TABLE users ADD COLUMN email TEXT DEFAULT ''`);
        await run(`ALTER TABLE users ADD COLUMN phone TEXT DEFAULT ''`);
        await run(`ALTER TABLE users ADD COLUMN avatar TEXT DEFAULT ''`); // Stockera l'image en Base64
    }
};
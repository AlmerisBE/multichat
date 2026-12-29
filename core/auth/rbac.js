const db = require('../database/DatabaseManager');
const UserRepository = require('./classes/UserRepository');

/**
 * Middleware qui vérifie si l'utilisateur possède une permission spécifique.
 * @param {string} requiredPermission - La permission requise (ex: "ban_users")
 */
const requirePermission = (requiredPermission) => {
    return async (req, res, next) => {
        try {
            // 1. Vérifier si l'utilisateur est bien connecté
            if (!req.session || !req.session.userId) {
                return res.status(401).json({ error: "Non authentifié." });
            }

            // 2. Instancier le dépôt et récupérer les permissions en base
            const userRepo = new UserRepository(db);
            const { is_banned, role_name, permissions } = await userRepo.getUserPermissions(req.session.userId);

            if (is_banned === 1) {
                return res.status(403).json({ error: "Compte suspendu." });
            }

            // 3. Le Super-Admin a tous les droits grâce au joker "*"
            if (permissions.includes('*')) {
                return next();
            }

            // 4. Vérifier la permission spécifique
            if (permissions.includes(requiredPermission)) {
                return next();
            }

            // 5. Rejet
            return res.status(403).json({ error: `Accès refusé. Nécessite la permission : ${requiredPermission}` });
        } catch (error) {
            return res.status(500).json({ error: "Erreur lors de la vérification des droits." });
        }
    };
};

module.exports = requirePermission;
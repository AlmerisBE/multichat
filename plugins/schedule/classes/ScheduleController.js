const ScheduleRepository = require('./ScheduleRepository');
const { GoogleGenerativeAI } = require('@google/generative-ai');

class ScheduleController {
    constructor(context) {
        this.context = context;
        this.scheduleRepo = new ScheduleRepository(context.db);
    }

    async getSchedules(req, res) {
        try {
            const schedules = await this.scheduleRepo.getSchedules(req.session.userId);
            res.json(schedules);
        } catch (e) {
            res.status(500).json({ error: e.message });
        }
    }

    async createSchedule(req, res) {
        try {
            const { start_time, duration_minutes, game_name, platforms, title, description } = req.body;
            if (!start_time || !game_name) return res.status(400).json({ error: "Champs requis manquants." });

            const id = await this.scheduleRepo.createSchedule(req.session.userId, start_time, duration_minutes, game_name, platforms || [], title, description);
            res.json({ success: true, id });
        } catch (e) {
            res.status(500).json({ error: e.message });
        }
    }

    async updateSchedule(req, res) {
        try {
            const { start_time, duration_minutes, game_name, platforms, title, description } = req.body;
            if (!start_time || !game_name) return res.status(400).json({ error: "Champs requis manquants." });

            await this.scheduleRepo.updateSchedule(req.session.userId, req.params.id, start_time, duration_minutes, game_name, platforms || [], title, description);
            res.json({ success: true });
        } catch (e) {
            res.status(500).json({ error: e.message });
        }
    }

    async deleteSchedule(req, res) {
        try {
            await this.scheduleRepo.deleteSchedule(req.session.userId, req.params.id);
            res.json({ success: true });
        } catch (e) {
            res.status(500).json({ error: e.message });
        }
    }

    async generateMetadata(req, res) {
        try {
            const { game_name, duration_minutes } = req.body;
            if (!game_name) return res.status(400).json({ error: "Le nom du jeu est requis pour générer du contenu." });

            if (!process.env.GEMINI_API_KEY) {
                return res.status(500).json({ error: "Clé API Gemini manquante dans le fichier .env." });
            }

            const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
            const model = genAI.getGenerativeModel({ model: "gemini-3.5-flash" });

            const prompt = `Agis comme un expert en communication Twitch/YouTube. 
            Génère un titre accrocheur (max 60 caractères, avec 1 ou 2 emojis) et une description dynamique (max 200 caractères) pour une diffusion en direct sur le jeu ou la catégorie "${game_name}". La durée prévue est de ${duration_minutes} minutes.
            Renvoie UNIQUEMENT un objet JSON strict avec deux clés: "title" et "description". Aucun formatage markdown autour.`;

            const result = await model.generateContent(prompt);
            let text = result.response.text().trim();

            if (text.startsWith('```json')) text = text.replace(/```json/g, '').replace(/```/g, '').trim();

            const jsonContent = JSON.parse(text);
            res.json({ success: true, title: jsonContent.title, description: jsonContent.description });

        } catch (error) {
            console.error("[IA] Erreur de génération :", error);

            // Détection de l'erreur 503 ou de la surcharge du modèle
            if (error.status === 503 || error.message.includes('503') || error.message.includes('high demand')) {
                return res.status(503).json({
                    errorCode: "schedule.err_ai_busy",
                    error: "Service indisponible (Surcharge)"
                });
            }

            // Pour toutes les autres erreurs
            res.status(500).json({
                errorCode: "schedule.err_ai_generic",
                error: `Erreur IA : ${error.message}`
            });
        }
    }
}

module.exports = ScheduleController;
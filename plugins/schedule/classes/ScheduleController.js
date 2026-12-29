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

    async getNextSchedule(req, res) {
        try {
            const schedule = await this.scheduleRepo.getNextSchedule(req.session.userId);
            res.json(schedule || null);
        } catch (e) {
            res.status(500).json({ error: e.message });
        }
    }

    async createSchedule(req, res) {
        try {
            const { start_time, duration_minutes, game_name, episode, difficulty, objective, platforms, title, description } = req.body;
            if (!start_time || !game_name) return res.status(400).json({ error: "Champs requis manquants." });

            const id = await this.scheduleRepo.createSchedule(req.session.userId, start_time, duration_minutes, game_name, episode, difficulty, objective, platforms || [], title, description);
            this.context.eventBus.emit('scheduleUpdated', { userId: req.session.userId });
            res.json({ success: true, id });
        } catch (e) {
            res.status(500).json({ error: e.message });
        }
    }

    async updateSchedule(req, res) {
        try {
            const { start_time, duration_minutes, game_name, episode, difficulty, objective, platforms, title, description } = req.body;
            if (!start_time || !game_name) return res.status(400).json({ error: "Champs requis manquants." });

            await this.scheduleRepo.updateSchedule(req.session.userId, req.params.id, start_time, duration_minutes, game_name, episode, difficulty, objective, platforms || [], title, description);
            this.context.eventBus.emit('scheduleUpdated', { userId: req.session.userId });
            res.json({ success: true });
        } catch (e) {
            res.status(500).json({ error: e.message });
        }
    }

    async deleteSchedule(req, res) {
        try {
            await this.scheduleRepo.deleteSchedule(req.session.userId, req.params.id);
            this.context.eventBus.emit('scheduleUpdated', { userId: req.session.userId });
            res.json({ success: true });
        } catch (e) {
            res.status(500).json({ error: e.message });
        }
    }

    async generateMetadata(req, res) {
        try {
            const { game_name, duration_minutes, episode, difficulty, objective } = req.body;

            if (!game_name) return res.status(400).json({ error: "Le nom du jeu est requis pour générer du contenu." });
            if (!process.env.GEMINI_API_KEY) {
                return res.status(500).json({ error: "Clé API Gemini manquante dans le fichier .env." });
            }

            const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
            const model = genAI.getGenerativeModel({
                model: process.env.GEMINI_MODEL || "gemini-2.5-flash",
                generationConfig: { responseMimeType: "application/json" }
            });

            const prompt = `Agis comme un expert en communication et SEO pour YouTube et Twitch.
Ta mission : générer un titre et une description pour une diffusion en direct, en optimisant le clic et le référencement.

--- CONTEXTE DU LIVE ---
Jeu / Catégorie : "${game_name}"
Durée prévue : ${duration_minutes} minutes
${episode ? `Épisode / Session : ${episode}` : ''}
${difficulty ? `Difficulté : ${difficulty}` : ''}
${objective ? `Objectif(s) : ${objective}` : ''}

--- RÈGLES ---
1. "title": Titre accrocheur (max 100 caractères, 1 à 2 emojis). Intègre l'épisode ou la difficulté si pertinent.
2. "description": Paragraphe engageant façon description YouTube (max 350 caractères). Donne le contexte, explique ce qu'il va se passer et utilise des mots-clés naturels liés au jeu.
3. Renvoie UNIQUEMENT un objet JSON strict avec les clés "title" et "description". Sans bloc markdown autour.`;

            // ⚡ NOUVEAU : Mécanisme d'Auto-Retry (Exponential Backoff)
            let retries = 3;
            let delay = 1000; // Délai initial de 1 seconde

            while (retries > 0) {
                try {
                    const result = await model.generateContent(prompt);
                    let text = result.response.text().trim();

                    if (text.startsWith('```json')) text = text.replace(/```json/g, '').replace(/```/g, '').trim();

                    const jsonContent = JSON.parse(text);
                    return res.json({ success: true, title: jsonContent.title, description: jsonContent.description });

                } catch (apiError) {
                    // Si l'erreur est une surcharge (503) et qu'il reste des tentatives
                    if ((apiError.status === 503 || (apiError.message && apiError.message.includes('503'))) && retries > 1) {
                        console.warn(`[IA] Surcharge API détectée. Nouvelle tentative silencieuse dans ${delay / 1000}s...`);
                        await new Promise(resolve => setTimeout(resolve, delay));
                        delay *= 2; // On double le temps d'attente (2 secondes au prochain tour)
                        retries--;
                    } else {
                        // On relance l'erreur vers le catch global si ce n'est pas un 503 ou si on a épuisé les essais
                        throw apiError;
                    }
                }
            }

        } catch (error) {
            console.error("[IA] Erreur définitive de génération :", error);

            if (error.status === 503 || (error.message && error.message.includes('503'))) {
                return res.status(503).json({ errorCode: "schedule.err_ai_busy", error: "Surcharge" });
            }
            res.status(500).json({ errorCode: "schedule.err_ai_generic", error: `Erreur IA : ${error.message}` });
        }
    }
}

module.exports = ScheduleController;
class ChatController {
    constructor(context) {
        this.context = context;
    }

    async sendMessage(req, res) {
        try {
            const { text, platforms, authorLabel } = req.body || {};
            const userId = req.session?.userId;
            const cleanText = typeof text === 'string' ? text.trim() : '';

            if (!cleanText || !platforms || !Array.isArray(platforms) || platforms.length === 0) {
                return res.status(400).json({ error: "Payload invalide." });
            }

            const uniquePlatforms = Array.from(new Set(platforms.filter((p) => typeof p === 'string' && p.trim())));
            if (uniquePlatforms.length === 0) {
                return res.status(400).json({ error: "Payload invalide." });
            }

            const outcomes = await Promise.all(
                uniquePlatforms.map(async (plat) => {
                    const normalizedPlat = plat.toLowerCase().trim();
                    const instance = this.context.platforms.getPlatformInstance(userId, normalizedPlat);
                    if (!instance) return { platform: normalizedPlat, ok: false };
                    try {
                        const ok = await instance.sendMessage(cleanText);
                        return { platform: normalizedPlat, ok: Boolean(ok) };
                    } catch (_) {
                        return { platform: normalizedPlat, ok: false };
                    }
                })
            );

            const sentPlatforms = outcomes.filter((o) => o.ok).map((o) => o.platform);
            const failedPlatforms = outcomes.filter((o) => !o.ok).map((o) => o.platform);
            const sentCount = sentPlatforms.length;

            if (sentCount === 0) {
                return res.status(502).json({
                    success: false,
                    sentCount: 0,
                    sentPlatforms: [],
                    failedPlatforms,
                    error: "Aucune plateforme cible n'a pu recevoir le message."
                });
            }

            // Synchronise les messages réellement envoyés vers tous les docks OBS, la Régie, l'overlay et l'historique SQLite
            if (this.context.eventBus && typeof this.context.eventBus.emit === 'function') {
                const safeAuthor = (typeof authorLabel === 'string' && authorLabel.trim())
                    ? authorLabel.trim().slice(0, 40)
                    : 'Focal (Vous)';
                const now = Date.now();
                sentPlatforms.forEach((plat) => {
                    this.context.eventBus.emit('chatMessage', {
                        userId,
                        msg: {
                            platform: plat,
                            author: safeAuthor,
                            text: cleanText,
                            color: '#00ffcc',
                            timestamp: now,
                            isSelf: true
                        }
                    });
                });
            }

            res.json({ success: true, sentCount, sentPlatforms, failedPlatforms });
        } catch (e) {
            res.status(500).json({ error: e.message });
        }
    }
}

module.exports = ChatController;
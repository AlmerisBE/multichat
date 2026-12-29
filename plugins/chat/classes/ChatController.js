class ChatController {
    constructor(context) {
        this.context = context;
    }

    async sendMessage(req, res) {
        try {
            const { text, platforms } = req.body;
            const userId = req.session.userId;
            
            if (!text || !platforms || !Array.isArray(platforms)) {
                return res.status(400).json({ error: "Payload invalide." });
            }

            const results = await Promise.all(
                platforms.map(async (plat) => {
                    const instance = this.context.platforms.getPlatformInstance(userId, plat);
                    if (!instance) return false;
                    try {
                        return await instance.sendMessage(text);
                    } catch (_) {
                        return false;
                    }
                })
            );
            const sentCount = results.filter(Boolean).length;
            res.json({ success: true, sentCount });
        } catch (e) {
            res.status(500).json({ error: e.message });
        }
    }
}

module.exports = ChatController;
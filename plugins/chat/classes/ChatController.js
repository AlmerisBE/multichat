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

            let sentCount = 0;
            for (const plat of platforms) {
                const instance = this.context.platforms.getPlatformInstance(userId, plat);
                if (instance) {
                    const success = await instance.sendMessage(text);
                    if (success) sentCount++;
                }
            }
            res.json({ success: true, sentCount });
        } catch (e) {
            res.status(500).json({ error: e.message });
        }
    }
}

module.exports = ChatController;
const ChatController = require('../classes/ChatController');

describe('ChatController - API d\'envoi de messages', () => {
    let controller;
    let mockContext;
    let req;
    let res;

    beforeEach(() => {
        mockContext = {
            eventBus: {
                emit: jest.fn()
            },
            platforms: {
                getPlatformInstance: jest.fn()
            }
        };

        controller = new ChatController(mockContext);

        req = {
            session: { userId: 1 },
            body: {}
        };
        res = {
            json: jest.fn(),
            status: jest.fn().mockReturnThis()
        };
    });

    it('devrait rejeter une requête avec une payload invalide (400)', async () => {
        req.body = { text: "Hello" }; // Manque 'platforms'
        await controller.sendMessage(req, res);
        expect(res.status).toHaveBeenCalledWith(400);

        req.body = { platforms: ['twitch'] }; // Manque 'text'
        await controller.sendMessage(req, res);
        expect(res.status).toHaveBeenCalledWith(400);
    });

    it('devrait déléguer l\'envoi aux instances de plateformes actives', async () => {
        req.body = { text: "Hello Live!", platforms: ['twitch', 'youtube'] };
        
        const mockTwitch = { sendMessage: jest.fn().mockResolvedValue(true) };
        const mockYoutube = { sendMessage: jest.fn().mockResolvedValue(false) }; // Simulation d'un échec sur YT

        mockContext.platforms.getPlatformInstance.mockImplementation((userId, plat) => {
            if (plat === 'twitch') return mockTwitch;
            if (plat === 'youtube') return mockYoutube;
            return null;
        });

        await controller.sendMessage(req, res);

        expect(mockTwitch.sendMessage).toHaveBeenCalledWith("Hello Live!");
        expect(mockYoutube.sendMessage).toHaveBeenCalledWith("Hello Live!");
        
        // 1 seul envoi réussi (Twitch), YouTube signalé en échec partiel
        expect(res.json).toHaveBeenCalledWith({
            success: true,
            sentCount: 1,
            sentPlatforms: ['twitch'],
            failedPlatforms: ['youtube']
        });
        expect(mockContext.eventBus.emit).toHaveBeenCalledTimes(1);
        expect(mockContext.eventBus.emit).toHaveBeenCalledWith('chatMessage', expect.objectContaining({
            userId: 1,
            msg: expect.objectContaining({
                platform: 'twitch',
                text: 'Hello Live!',
                isSelf: true
            })
        }));
    });

    it('devrait retourner 502 si aucune plateforme cible ne parvient à envoyer le message', async () => {
        req.body = { text: "Message perdu", platforms: ['youtube'] };
        mockContext.platforms.getPlatformInstance.mockReturnValue({
            sendMessage: jest.fn().mockResolvedValue(false)
        });

        await controller.sendMessage(req, res);

        expect(res.status).toHaveBeenCalledWith(502);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
            success: false,
            sentCount: 0,
            failedPlatforms: ['youtube']
        }));
        expect(mockContext.eventBus.emit).not.toHaveBeenCalled();
    });
});
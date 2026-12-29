// __mocks__/@redis/client.js

// ⚡ Stockage universel des listeners (Canaux stricts et Motifs)
const channelListeners = new Map();
const patternListeners = new Map();

const redisClientMock = {
    on: jest.fn(),
    connect: jest.fn().mockResolvedValue(),
    disconnect: jest.fn().mockResolvedValue(),
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue('OK'),
    del: jest.fn().mockResolvedValue(1),
    quit: jest.fn().mockResolvedValue('OK'),
    
    // ⚡ Capture des abonnements aux canaux stricts (ex: focal:bus:global)
    subscribe: jest.fn((channels, callback) => {
        const chs = Array.isArray(channels) ? channels : [channels];
        chs.forEach(channel => {
            if (!channelListeners.has(channel)) channelListeners.set(channel, []);
            channelListeners.get(channel).push(callback);
        });
        return Promise.resolve();
    }),
    unsubscribe: jest.fn().mockResolvedValue(),
    
    // ⚡ Capture des abonnements aux motifs dynamiques (ex: focal:bus:user:*)
    pSubscribe: jest.fn((patterns, callback) => {
        const pts = Array.isArray(patterns) ? patterns : [patterns];
        pts.forEach(pattern => {
            if (!patternListeners.has(pattern)) patternListeners.set(pattern, []);
            patternListeners.get(pattern).push(callback);
        });
        return Promise.resolve();
    }),
    pUnsubscribe: jest.fn().mockResolvedValue(),

    // ⚡ Simulation complète du routeur interne de Redis
    publish: jest.fn((targetChannel, message) => {
        // 1. Déclencher les écouteurs du canal strict
        if (channelListeners.has(targetChannel)) {
            channelListeners.get(targetChannel).forEach(cb => cb(message, targetChannel));
        }
        
        // 2. Déclencher les écouteurs de pattern correspondants
        patternListeners.forEach((callbacks, pattern) => {
            // Transforme le pattern Redis (ex: focal:bus:user:*) en Regex JS (focal:bus:user:.*)
            const regex = new RegExp('^' + pattern.replace(/\*/g, '.*') + '$');
            if (regex.test(targetChannel)) {
                callbacks.forEach(cb => cb(message, targetChannel));
            }
        });
        
        return Promise.resolve(1);
    })
};

// Permet au subClient d'avoir accès exactement à la même instance et aux mêmes écouteurs
redisClientMock.duplicate = jest.fn(() => redisClientMock);

module.exports = {
    createClient: jest.fn(() => redisClientMock)
};
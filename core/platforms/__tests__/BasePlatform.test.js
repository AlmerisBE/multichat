const BasePlatform = require('../BasePlatform');
const EventEmitter = require('events');
const fs = require('fs');
const express = require('express');

jest.mock('fs');
jest.mock('express', () => {
    const mockRouter = { use: jest.fn() };
    return {
        Router: jest.fn(() => mockRouter),
        static: jest.fn(() => 'static_middleware')
    };
});
jest.mock('../../utils/Logger', () => ({
    info: jest.fn(),
    error: jest.fn()
}));

describe('BasePlatform', () => {
    let context;
    let eventBus;

    beforeEach(() => {
        eventBus = new EventEmitter();
        // ⚡ Simulation du comportement custom de routage de Focal
        eventBus.on = function(eventName, listener, userId) {
            this.addListener(userId ? `${eventName}:${userId}` : eventName, listener);
        };
        eventBus.emit = function(eventName, payload) {
            if (payload && payload.userId) this.listeners(`${eventName}:${payload.userId}`).forEach(cb => cb(payload));
            this.listeners(eventName).forEach(cb => cb(payload));
        };
        context = { eventBus };
        jest.clearAllMocks();
        fs.existsSync.mockReturnValue(false);
    });

    it('devrait initialiser les propriétés de base', () => {
        const platform = new BasePlatform('test', { dependsOnAir: true }, context, 1);
        expect(platform.name).toBe('test');
        expect(platform.config).toEqual({ dependsOnAir: true });
        expect(platform.context).toBe(context);
        expect(platform.userId).toBe(1);
        expect(platform.isOnAir).toBe(false);
    });

    it('devrait monter le dossier public s\'il existe', () => {
        fs.existsSync.mockReturnValue(true);
        const platform = new BasePlatform('test', {}, context, 1);
        expect(fs.existsSync).toHaveBeenCalled();
        expect(express.static).toHaveBeenCalled();
        expect(platform.router.use).toHaveBeenCalledWith('/assets/test', 'static_middleware');
    });

    describe('onAirWakeUp & onAirSleep', () => {
        it('devrait gérer onAirWakeUp', () => {
            const platform = new BasePlatform('test', {}, context, 1);
            platform._startLiveServices = jest.fn().mockReturnValue(true);
            
            expect(platform.onAirWakeUp()).toBe(true);
            expect(platform.isOnAir).toBe(true);
            expect(platform._startLiveServices).toHaveBeenCalled();
            
            // Si déjà onAir, ne rien faire
            platform._startLiveServices.mockClear();
            expect(platform.onAirWakeUp()).toBe(true);
            expect(platform._startLiveServices).not.toHaveBeenCalled();
        });

        it('devrait gérer onAirSleep', () => {
            const platform = new BasePlatform('test', {}, context, 1);
            platform.isOnAir = true;
            platform._stopLiveServices = jest.fn();
            
            platform.onAirSleep();
            expect(platform.isOnAir).toBe(false);
            expect(platform._stopLiveServices).toHaveBeenCalled();
        });
    });

    describe('EventBus listener', () => {
        it('devrait réagir au signal onAirStatusChanged', () => {
            const platform = new BasePlatform('test', { dependsOnAir: true }, context, 1);
            platform.onAirWakeUp = jest.fn();
            platform.onAirSleep = jest.fn();

            eventBus.emit('onAirStatusChanged', { userId: 1, online: true });
            expect(platform.onAirWakeUp).toHaveBeenCalled();

            eventBus.emit('onAirStatusChanged', { userId: 1, online: false });
            expect(platform.onAirSleep).toHaveBeenCalled();

            // Pas d'appel si userId différent
            platform.onAirWakeUp.mockClear();
            eventBus.emit('onAirStatusChanged', { userId: 2, online: true });
            expect(platform.onAirWakeUp).not.toHaveBeenCalled();
        });
    });

    describe('Méthodes d\'émission', () => {
        let platform;
        beforeEach(() => {
            platform = new BasePlatform('test', {}, context, 1);
            jest.spyOn(eventBus, 'emit');
            jest.spyOn(Date, 'now').mockReturnValue(123);
        });

        afterEach(() => {
            jest.restoreAllMocks();
        });

        it('devrait émettre emitMessage', () => {
            platform.emitMessage('user1', 'hello', 'red');
            expect(eventBus.emit).toHaveBeenCalledWith('chatMessage', {
                userId: 1,
                msg: { platform: 'test', author: 'user1', text: 'hello', color: 'red', timestamp: 123 }
            });
        });

        it('devrait propager isHighlight et meta lors d\'un emitMessage enrichi', () => {
            platform.emitMessage('user1', 'Super!', '#FFD700', {
                isHighlight: true,
                meta: { type: 'superchat', amount: '5,00 €' }
            });
            expect(eventBus.emit).toHaveBeenCalledWith('chatMessage', {
                userId: 1,
                msg: {
                    platform: 'test',
                    author: 'user1',
                    text: 'Super!',
                    color: '#FFD700',
                    timestamp: 123,
                    isHighlight: true,
                    meta: { type: 'superchat', amount: '5,00 €' }
                }
            });
        });

        it('devrait émettre emitMemberList', () => {
            platform.emitMemberList(['user1']);
            expect(eventBus.emit).toHaveBeenCalledWith('memberListUpdate', {
                userId: 1,
                payload: { platform: 'test', members: ['user1'] }
            });
        });

        it('devrait émettre emitEvent', () => {
            platform.emitEvent('sub', 'user1', '1 mois');
            expect(eventBus.emit).toHaveBeenCalledWith('streamEvent', {
                userId: 1,
                event: { platform: 'test', type: 'sub', username: 'user1', detail_text: '1 mois', timestamp: 123 }
            });
        });

        it('devrait émettre emitRollback', () => {
            platform.emitRollback();
            expect(eventBus.emit).toHaveBeenCalledWith('rollbackOnAir', { userId: 1 });
        });
    });

    describe('Méthodes abstraites et utilitaires', () => {
        let platform;
        beforeEach(() => { platform = new BasePlatform('test', {}, context, 1); });

        it('devrait lever une erreur sur init et connect', async () => {
            await expect(platform.init()).rejects.toThrow();
            expect(() => platform.connect()).toThrow();
        });

        it('devrait retourner des valeurs par défaut pour sendMessage, getMetrics, getMedia', async () => {
            expect(await platform.sendMessage('test')).toBe(false);
            expect(await platform.getMetrics()).toBeNull();
            expect(await platform.getMedia({})).toEqual([]);
        });

        it('devrait retourner le manifeste par défaut', () => {
            expect(platform.getManifest()).toEqual({
                id: 'test',
                displayName: 'Test',
                icon: 'bi-box',
                color: '#ffffff'
            });
        });

        it('devrait nettoyer les écouteurs lors de destroy', () => {
            platform.disconnect = jest.fn();
            jest.spyOn(eventBus, 'off');
            jest.spyOn(platform, 'removeAllListeners');

            platform.destroy();

            expect(eventBus.off).toHaveBeenCalledWith('onAirStatusChanged', expect.any(Function), 1);
            expect(platform.disconnect).toHaveBeenCalled();
            expect(platform.removeAllListeners).toHaveBeenCalled();
        });
    });
});
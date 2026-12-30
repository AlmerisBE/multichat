const express = require('express');
const request = require('supertest');
const OverlaysPlugin = require('../OverlaysPlugin');
const TemplateManager = require('../classes/TemplateManager');
const SocketHandler = require('../../../core/sockets/SocketHandler');
const SecurityController = require('../../../modules/security/classes/SecurityController');
const ChatDispatcher = require('../../chat/classes/ChatDispatcher');
const BasePlatform = require('../../../core/platforms/BasePlatform');
const EventBus = require('../../../core/events/EventBus');

jest.mock('../../../core/utils/Logger', () => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn()
}));

jest.mock('../../../core/database/DatabaseManager', () => ({}));

jest.mock('bcrypt', () => ({ compare: jest.fn(), hash: jest.fn() }));
jest.mock('otplib', () => ({
    generateSecret: jest.fn(() => 'SECRET123'),
    verify: jest.fn(),
    generateURI: jest.fn(() => 'otpauth://totp/Test')
}));
jest.mock('qrcode', () => ({ toDataURL: jest.fn().mockResolvedValue('data:image/png;base64,123') }));
jest.mock('socket.io', () => ({
    Server: jest.fn(() => ({
        use: jest.fn(),
        on: jest.fn(),
        to: jest.fn().mockReturnThis(),
        in: jest.fn().mockReturnThis(),
        emit: jest.fn(),
        fetchSockets: jest.fn().mockResolvedValue([])
    }))
}));

describe('Correctifs v1.5.3 - Écrans de diffusion / Overlays OBS & Studio', () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    describe('TemplateManager - Découverte et cache TTL des 5 modèles', () => {
        it('devrait charger les 5 modèles officiels et réutiliser le cache mémoire', () => {
            const manager = new TemplateManager();
            const firstCall = manager.getAvailableTemplates();
            const secondCall = manager.getAvailableTemplates();

            const ids = firstCall.map((t) => t.id).sort();
            expect(ids).toEqual([
                'default-ending',
                'default-starting',
                'neon-brb',
                'widget-alerts',
                'widget-chat'
            ]);
            expect(secondCall).toBe(firstCall);

            manager.clearCache();
            const thirdCall = manager.getAvailableTemplates();
            expect(thirdCall).not.toBe(firstCall);
            expect(thirdCall).toHaveLength(5);
        });
    });

    describe('OverlaysPlugin & OverlaysController - Pré-configuration, validation stricte et sécurité OBS', () => {
        let app;
        let overlaysStore;
        let ownerRow;
        let mockSockets;
        let currentSessionUserId;

        beforeEach(() => {
            overlaysStore = [];
            ownerRow = { id: 42, username: 'almeris', is_banned: 0, widget_key: 'valid-obs-key' };
            currentSessionUserId = 42;
            mockSockets = {
                broadcastOverlayUpdate: jest.fn()
            };

            const mockContext = {
                db: {
                    all: jest.fn(async (sql, params) => {
                        if (sql.includes('FROM overlays')) {
                            return overlaysStore.filter((o) => o.user_id === params[0]);
                        }
                        return [];
                    }),
                    get: jest.fn(async (sql, params) => {
                        if (sql.includes('FROM overlays WHERE id = ? AND user_id = ?')) {
                            return overlaysStore.find((o) => String(o.id) === String(params[0]) && o.user_id === params[1]) || null;
                        }
                        if (sql.includes('FROM overlays WHERE uuid = ?')) {
                            return overlaysStore.find((o) => o.uuid === params[0]) || null;
                        }
                        if (sql.includes('FROM users')) {
                            return ownerRow;
                        }
                        return null;
                    }),
                    run: jest.fn(async (sql, params) => {
                        if (sql.includes('INSERT INTO overlays')) {
                            const newId = overlaysStore.length + 1;
                            overlaysStore.push({
                                id: newId,
                                user_id: params[0],
                                uuid: params[1],
                                name: params[2],
                                type: params[3],
                                template_name: params[4],
                                pack_name: 'default',
                                settings_json: params[5]
                            });
                            return { lastID: newId, changes: 1 };
                        }
                        if (sql.includes('UPDATE overlays SET template_name = ?')) {
                            const target = overlaysStore.find(
                                (o) => String(o.id) === String(params[3]) && o.user_id === params[4]
                            );
                            if (target) {
                                target.template_name = params[0];
                                target.pack_name = params[1];
                                target.settings_json = params[2];
                                return { changes: 1 };
                            }
                            return { changes: 0 };
                        }
                        if (sql.includes('DELETE FROM overlays')) {
                            const before = overlaysStore.length;
                            overlaysStore = overlaysStore.filter(
                                (o) => !(o.user_id === params[0] && String(o.id) === String(params[1]))
                            );
                            return { changes: before - overlaysStore.length };
                        }
                        return { changes: 1 };
                    })
                },
                sockets: mockSockets,
                eventBus: new EventBus()
            };

            app = express();
            app.use(express.json());
            app.use((req, _res, next) => {
                req.session = currentSessionUserId ? { userId: currentSessionUserId } : null;
                next();
            });
            const router = express.Router();
            jest.spyOn(express, 'static').mockImplementation(() => (_req, _res, next) => next());
            const plugin = new OverlaysPlugin(mockContext);
            plugin.registerRoutes(router, (_req, _res, next) => next(), () => (_req, _res, next) => next());
            app.use(router);
        });

        it('devrait pré-attribuer un modèle compatible et ses valeurs par défaut dès la création (zéro 404 dans OBS)', async () => {
            const createRes = await request(app)
                .post('/api/overlays')
                .send({ name: 'Écran Pause Café', type: 'brb' });

            expect(createRes.status).toBe(200);
            expect(createRes.body.template_name).toBe('neon-brb');

            const created = overlaysStore[0];
            expect(created.template_name).toBe('neon-brb');
            const parsedDefaults = JSON.parse(created.settings_json);
            expect(parsedDefaults.main_title).toBe('Je reviens très vite !');
            expect(parsedDefaults.theme_color).toBe('#00ffcc');

            // L'URL OBS fonctionne immédiatement sans passer par l'éditeur
            const obsRes = await request(app).get(`/widget/overlay/${created.uuid}?key=valid-obs-key`);
            expect(obsRes.status).toBe(200);
            expect(obsRes.text).toContain('"isPreview":false');
            expect(obsRes.text).toContain('"templateName":"neon-brb"');
        });

        it('devrait rejeter les types invalides ou les noms vides sur POST /api/overlays', async () => {
            const invalidType = await request(app)
                .post('/api/overlays')
                .send({ name: 'Test', type: 'hacker_type' });
            expect(invalidType.status).toBe(400);

            const emptyName = await request(app)
                .post('/api/overlays')
                .send({ name: '   ', type: 'starting' });
            expect(emptyName.status).toBe(400);
        });

        it('devrait valider la propriété, filtrer les clés obsolètes et diffuser overlay-config-updated lors de la sauvegarde', async () => {
            await request(app)
                .post('/api/overlays')
                .send({ name: 'Chat Jeu', type: 'chatting' });
            const created = overlaysStore[0];

            // Modèle inexistant -> 400
            const unknownTpl = await request(app)
                .put(`/api/overlays/${created.id}/config`)
                .send({ template_name: 'inexistant', settings: {} });
            expect(unknownTpl.status).toBe(400);

            // Autre utilisateur -> 404
            currentSessionUserId = 999;
            const wrongOwner = await request(app)
                .put(`/api/overlays/${created.id}/config`)
                .send({ template_name: 'widget-alerts', settings: {} });
            expect(wrongOwner.status).toBe(404);
            currentSessionUserId = 42;

            // Sauvegarde valide avec clés parasites d'un ancien modèle -> nettoyées + broadcast WebSocket
            const updateRes = await request(app)
                .put(`/api/overlays/${created.id}/config`)
                .send({
                    template_name: 'widget-alerts',
                    settings: {
                        alert_duration: '7',
                        primary_color: '#00ff88',
                        obsolete_key_from_other_tpl: 'should_be_removed'
                    }
                });

            expect(updateRes.status).toBe(200);
            expect(updateRes.body.settings).toEqual({
                alert_duration: '7',
                primary_color: '#00ff88',
                text_color: '#ffffff',
                ignore_gift_recipients: true
            });
            expect(mockSockets.broadcastOverlayUpdate).toHaveBeenCalledWith(42, {
                uuid: created.uuid,
                template_name: 'widget-alerts',
                settings: updateRes.body.settings
            });
        });

        it('devrait appliquer strictement la sécurité sur /widget/overlay/:uuid (clé invalide, compte banni, aperçu isolé)', async () => {
            await request(app)
                .post('/api/overlays')
                .send({ name: 'Intro Live', type: 'starting' });
            const created = overlaysStore[0];

            // Mauvaise clé -> 403
            const badKey = await request(app).get(`/widget/overlay/${created.uuid}?key=bad`);
            expect(badKey.status).toBe(403);

            // Aperçu Studio sans session propriétaire -> 403
            currentSessionUserId = null;
            const unauthPreview = await request(app).get(`/widget/overlay/${created.uuid}?preview=default-starting`);
            expect(unauthPreview.status).toBe(403);

            // Aperçu Studio avec session propriétaire sur un autre modèle -> isPreview:true et réglages par défaut propres
            currentSessionUserId = 42;
            const validPreview = await request(app).get(`/widget/overlay/${created.uuid}?preview=widget-alerts`);
            expect(validPreview.status).toBe(200);
            expect(validPreview.text).toContain('"isPreview":true');
            expect(validPreview.text).toContain('"primary_color":"#ff007f"');
            expect(validPreview.text).not.toContain('"countdown_minutes"');

            // Tentative de traversée de chemin -> 400
            const traversal = await request(app).get(`/widget/overlay/${created.uuid}?preview=../secret`);
            expect(traversal.status).toBe(400);

            // Compte suspendu -> 403 même avec la bonne clé OBS
            ownerRow.is_banned = 1;
            const bannedRes = await request(app).get(`/widget/overlay/${created.uuid}?key=valid-obs-key`);
            expect(bannedRes.status).toBe(403);
        });
    });

    describe('SocketHandler, SecurityController, ChatDispatcher & BasePlatform - Révocation, Bots et Sub Bombs', () => {
        it('devrait révoquer et déconnecter uniquement les sockets OBS widgetKey lors de regenerateWidgetKey', async () => {
            const widgetSock = {
                handshake: { query: { widgetKey: 'old-key' } },
                emit: jest.fn(),
                disconnect: jest.fn()
            };
            const dashboardSock = {
                handshake: { query: {} },
                emit: jest.fn(),
                disconnect: jest.fn()
            };

            const fakeIo = {
                in: jest.fn().mockReturnThis(),
                to: jest.fn().mockReturnThis(),
                emit: jest.fn(),
                fetchSockets: jest.fn().mockResolvedValue([widgetSock, dashboardSock])
            };
            const handler = Object.create(SocketHandler.prototype);
            handler.io = fakeIo;

            const disconnectedCount = await handler.disconnectWidgetSockets(42);
            expect(disconnectedCount).toBe(1);
            expect(widgetSock.emit).toHaveBeenCalledWith('widget-key-revoked');
            expect(widgetSock.disconnect).toHaveBeenCalledWith(true);
            expect(dashboardSock.disconnect).not.toHaveBeenCalled();

            // Vérifie que SecurityController.regenerateWidgetKey déclenche bien cette révocation
            const secCtrl = new SecurityController({
                db: {},
                sockets: handler
            });
            secCtrl.userRepo = {
                regenerateWidgetKey: jest.fn().mockResolvedValue('new-key-xyz')
            };
            const disconnectSpy = jest.spyOn(handler, 'disconnectWidgetSockets');

            const resJson = jest.fn();
            await secCtrl.regenerateWidgetKey(
                { session: { userId: 42 } },
                { json: resJson, status: jest.fn().mockReturnThis() }
            );
            expect(disconnectSpy).toHaveBeenCalledWith(42);
            expect(resJson).toHaveBeenCalledWith({ success: true, key: 'new-key-xyz' });
        });

        it('devrait marquer isIgnoredBot sur les bots ignorés dans ChatDispatcher sans muter les messages normaux', async () => {
            const broadcastMessage = jest.fn();
            const eventBus = new EventBus();
            const mockDb = {
                get: jest.fn().mockResolvedValue({ ignored_bots: JSON.stringify(['Nightbot', 'StreamElements']) })
            };

            const dispatcher = new ChatDispatcher({
                db: mockDb,
                eventBus,
                sockets: { broadcastMessage }
            });

            await dispatcher.ensureIgnoredBotsLoaded(42);

            const normalMsg = { platform: 'twitch', author: 'Viewer1', text: 'Salut !' };
            dispatcher.handleMessage(42, normalMsg);
            expect(broadcastMessage).toHaveBeenCalledWith(42, normalMsg);

            const botMsg = { platform: 'twitch', author: 'nightbot', text: '!socials' };
            dispatcher.handleMessage(42, botMsg);
            expect(broadcastMessage).toHaveBeenLastCalledWith(
                42,
                expect.objectContaining({ author: 'nightbot', isIgnoredBot: true })
            );

            // Mise à jour dynamique via EventBus
            eventBus.emit('ignoredBotsUpdated', { userId: 42, bots: ['moobot'] });
            const formerBotMsg = { platform: 'twitch', author: 'nightbot', text: 'Actif' };
            dispatcher.handleMessage(42, formerBotMsg);
            expect(broadcastMessage).toHaveBeenLastCalledWith(42, formerBotMsg);
        });

        it('devrait propager isGiftRecipient uniquement lorsque précisé sur BasePlatform.emitEvent', () => {
            const eventBus = new EventBus();
            const emitted = [];
            eventBus.on('streamEvent', (payload) => emitted.push(payload));

            const platform = new BasePlatform('twitch', { enabled: true }, { eventBus, db: {} }, 7);
            platform.emitEvent('sub', 'ViewerNormal', 'Tier 1');
            platform.emitEvent('sub', 'LuckyRecipient', 'Abonnement de Niveau 1', { isGiftRecipient: true });

            expect(emitted[0].event).not.toHaveProperty('isGiftRecipient');
            expect(emitted[1].event.isGiftRecipient).toBe(true);
        });
    });
});

const PlatformRepository = require('../../../core/platforms/classes/PlatformRepository');
const YouTubeQuotaGovernor = require('../../../platforms/youtube/quota/YouTubeQuotaGovernor');

const ALLOWED_PLATFORMS = new Set(['twitch', 'youtube']);

class PlatformController {
    constructor(context) {
        this.context = context;
        this.platformRepo = new PlatformRepository(context.db);
    }

    getManifest(req, res) {
        const manifest = {};
        for (const [name, instance] of this.context.platforms.masterInstances.entries()) {
            manifest[name] = instance.getManifest();
        }
        res.json(manifest);
    }

    toggleOnAir(req, res) {
        const state = this.context.onAirManager.getState(req.session.userId);
        if (typeof this.context.onAirManager.setManualState === 'function') {
            this.context.onAirManager.setManualState(req.session.userId, !state);
        } else {
            this.context.onAirManager.toggleState(req.session.userId, !state);
        }
        const finalState = this.context.onAirManager.getState(req.session.userId);
        res.json({ success: true, isOnAir: finalState });
    }

    async togglePlatform(req, res) {
        try {
            const rawPlatform = req.body?.platform;
            const platform = typeof rawPlatform === 'string' ? rawPlatform.trim().toLowerCase() : rawPlatform;
            if (platform !== undefined && !ALLOWED_PLATFORMS.has(platform)) {
                return res.status(400).json({ error: "Plateforme invalide." });
            }
            const isEnabled = Boolean(req.body?.enabled);
            const userId = req.session.userId;

            await this.platformRepo.updatePlatformStatus(userId, platform, isEnabled ? 1 : 0);

            if (typeof this.context.platforms?.setPlatformLiveEnabled === 'function') {
                await this.context.platforms.setPlatformLiveEnabled(userId, platform, isEnabled);
            }

            res.json({ success: true });
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    _extractAccountLabel(platform, tokensJson) {
        if (!tokensJson) return null;
        try {
            const parsed = JSON.parse(tokensJson);
            if (platform === 'twitch') {
                const name = parsed.display_name || parsed.login;
                return name ? `@${String(name).replace(/^@+/, '')}` : null;
            }
            if (platform === 'youtube') {
                if (parsed.channel_title && parsed.custom_url) {
                    return `${parsed.channel_title} (${parsed.custom_url})`;
                }
                return parsed.channel_title || parsed.custom_url || parsed.channel_id || null;
            }
        } catch (_) {}
        return null;
    }

    async getPlatformStatus(req, res) {
        try {
            const platform = req.params.platform;
            const userId = req.session.userId;
            const row = await this.platformRepo.getPlatformOAuthConfig(userId, platform);
            const payload = {
                hasTokens: !!row?.tokens_json,
                isEnabled: row?.is_enabled === 1
            };

            const accountLabel = this._extractAccountLabel(platform, row?.tokens_json);
            if (accountLabel) {
                payload.accountLabel = accountLabel;
            }
            if (row?.auth_error) {
                payload.authError = row.auth_error;
            }

            if (platform === 'youtube') {
                let targetHours = 9;
                if (row?.settings_json) {
                    try {
                        const parsedSettings = JSON.parse(row.settings_json);
                        targetHours = YouTubeQuotaGovernor.normalizeTargetHours(parsedSettings.targetHours);
                    } catch (_) {}
                }
                const governor = YouTubeQuotaGovernor.getShared(this.context?.db);
                payload.quota = await governor.getSnapshot(targetHours);
            }

            res.json(payload);
        } catch (e) { res.status(500).json({ error: e.message }); }
    }

    async updateQuotaProfile(req, res) {
        try {
            const userId = req.session.userId;
            const targetHours = YouTubeQuotaGovernor.normalizeTargetHours(req.body?.targetHours);
            await this.platformRepo.updatePlatformSettings(userId, 'youtube', { targetHours });

            const ytInst = this.context.platforms?.getPlatformInstance?.(userId, 'youtube');
            if (ytInst && typeof ytInst.setTargetHours === 'function') {
                ytInst.setTargetHours(targetHours);
            }

            const governor = YouTubeQuotaGovernor.getShared(this.context?.db);
            const quota = await governor.getSnapshot(targetHours);
            res.json({ success: true, targetHours, quota });
        } catch (e) {
            res.status(500).json({ error: e.message });
        }
    }

    async rescanYouTubeLive(req, res) {
        try {
            const userId = req.session.userId;
            await this.context.platforms?.initializeUserSession?.(userId);
            const ytInst = this.context.platforms?.getPlatformInstance?.(userId, 'youtube');

            if (!ytInst || typeof ytInst.rescanLive !== 'function') {
                return res.status(404).json({ error: "Module YouTube non disponible." });
            }
            if (ytInst._liveEnabled === false) {
                return res.status(409).json({ error: "Les directs YouTube sont actuellement en pause." });
            }

            const scanResult = await ytInst.rescanLive();
            if (scanResult.found && this.context.onAirManager) {
                if (typeof this.context.onAirManager.setPlatformLiveState === 'function'
                    && ['live', 'liveStarting', 'testing'].includes(scanResult.broadcastStatus || 'live')) {
                    this.context.onAirManager.setPlatformLiveState(userId, 'youtube', true);
                } else if (!this.context.onAirManager.getState(userId)) {
                    if (typeof this.context.onAirManager.setManualState === 'function') {
                        this.context.onAirManager.setManualState(userId, true);
                    } else {
                        this.context.onAirManager.toggleState(userId, true);
                    }
                }
            }

            const governor = YouTubeQuotaGovernor.getShared(this.context?.db);
            const quota = await governor.getSnapshot(ytInst.eventManager?.targetHours || 9);
            res.json({ success: true, ...scanResult, quota });
        } catch (e) {
            res.status(500).json({ error: e.message });
        }
    }

    getAuthUrl(req, res) {
        const inst = this.context.platforms.masterInstances.get(req.params.platform);
        if (inst) {
            const state = typeof inst.oauthManager.generateOAuthState === 'function'
                ? inst.oauthManager.generateOAuthState(req)
                : undefined;
            res.redirect(state !== undefined ? inst.oauthManager.getAuthUrl(state) : inst.oauthManager.getAuthUrl());
        } else {
            res.status(404).json({ error: "Invalide" });
        }
    }

    async deletePlatform(req, res) {
        try {
            const platform = req.params.platform;
            const userId = req.session.userId;

            await this.platformRepo.deleteTokens(userId, platform);

            const inst = this.context.platforms.masterInstances.get(platform);
            if (inst) inst.emit('oauth_force_disconnect', userId);

            res.json({ success: true });
        } catch (err) { res.status(500).json({ error: err.message }); }
    }
}

module.exports = PlatformController;
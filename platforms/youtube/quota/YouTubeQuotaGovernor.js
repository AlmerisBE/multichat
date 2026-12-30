const Logger = require('../../../core/utils/Logger');

const DEFAULT_DAILY_LIMIT = 10000;
const DEFAULT_RESERVE_UNITS = 1800;
const HARD_STOP_RATIO = 0.96;

const VALID_TARGET_HOURS = new Set([4, 6, 9, 12]);

const ENDPOINT_COSTS = {
    'channels.list': 1,
    'liveBroadcasts.list': 1,
    'videos.list': 1,
    'playlistItems.list': 1,
    'liveChatMessages.list': 5,
    'liveChatMessages.insert': 20
};

/**
 * Régulateur centralisé du quota YouTube Data API v3 (Quota Pacer).
 * - Suit la consommation journalière réelle calée sur minuit heure du Pacifique (America/Los_Angeles).
 * - Adapte dynamiquement la cadence de scrutation du tchat selon 4 vitesses d'activité
 *   et la durée cible de diffusion quotidienne (par défaut : 9h pour couvrir 8 à 10h/jour).
 */
class YouTubeQuotaGovernor {
    constructor(db = null, options = {}) {
        this.db = db;
        this.dailyLimit = Number(options.dailyLimit || process.env.YOUTUBE_DAILY_QUOTA_LIMIT) || DEFAULT_DAILY_LIMIT;
        this.reserveUnits = Number(options.reserveUnits) >= 0 ? Number(options.reserveUnits) : DEFAULT_RESERVE_UNITS;

        this.currentDateKey = YouTubeQuotaGovernor.getPacificDateKey();
        this.unitsUsed = 0;
        this.breakdown = {};
        this._loadedDateKey = null;
        this._loadPromise = null;
        this._flushTimer = null;
        this._dirty = false;
    }

    /**
     * Retourne la clé journalière YYYY-MM-DD dans le fuseau de remise à zéro Google (America/Los_Angeles)
     */
    static getPacificDateKey(nowMs = Date.now()) {
        try {
            const parts = new Intl.DateTimeFormat('en-CA', {
                timeZone: 'America/Los_Angeles',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit'
            }).formatToParts(new Date(nowMs));
            const year = parts.find((p) => p.type === 'year')?.value;
            const month = parts.find((p) => p.type === 'month')?.value;
            const day = parts.find((p) => p.type === 'day')?.value;
            if (year && month && day) return `${year}-${month}-${day}`;
        } catch (_) {}
        return new Date(nowMs).toISOString().slice(0, 10);
    }

    /**
     * Estime le prochain minuit Pacific Time en timestamp UTC (ms) pour l'affichage UI
     */
    static getNextPacificResetTimestamp(nowMs = Date.now()) {
        try {
            const currentKey = YouTubeQuotaGovernor.getPacificDateKey(nowMs);
            // Recherche par pas d'une heure puis affinage à la minute (gère automatiquement PST/PDT)
            let probe = nowMs + (15 * 60 * 1000);
            const maxProbe = nowMs + (26 * 3600 * 1000);
            while (probe < maxProbe && YouTubeQuotaGovernor.getPacificDateKey(probe) === currentKey) {
                probe += 30 * 60 * 1000;
            }
            while (probe > nowMs && YouTubeQuotaGovernor.getPacificDateKey(probe - 60 * 1000) !== currentKey) {
                probe -= 60 * 1000;
            }
            return Math.ceil(probe / 60000) * 60000;
        } catch (_) {
            return nowMs + (8 * 3600 * 1000);
        }
    }

    static normalizeTargetHours(val) {
        const parsed = parseInt(val, 10);
        if (VALID_TARGET_HOURS.has(parsed)) return parsed;
        if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 24) return parsed;
        return 9;
    }

    _rolloverIfNeeded(nowMs = Date.now()) {
        const key = YouTubeQuotaGovernor.getPacificDateKey(nowMs);
        if (key !== this.currentDateKey) {
            this.currentDateKey = key;
            this.unitsUsed = 0;
            this.breakdown = {};
            this._loadedDateKey = key;
            this._dirty = true;
            this._scheduleFlush();
        }
    }

    async ensureLoaded(nowMs = Date.now()) {
        const key = YouTubeQuotaGovernor.getPacificDateKey(nowMs);
        if (this._loadedDateKey === key) return;
        if (this._loadPromise) return await this._loadPromise;

        this._loadPromise = (async () => {
            this.currentDateKey = key;
            if (!this.db || typeof this.db.get !== 'function') {
                this._loadedDateKey = key;
                return;
            }
            try {
                const row = await this.db.get(
                    `SELECT units_used, calls_breakdown_json FROM youtube_quota_usage WHERE quota_date = ?`,
                    [key]
                );
                if (row) {
                    this.unitsUsed = Math.max(this.unitsUsed, Number(row.units_used) || 0);
                    try {
                        const dbBreakdown = JSON.parse(row.calls_breakdown_json || '{}');
                        this.breakdown = { ...dbBreakdown, ...this.breakdown };
                    } catch (_) {}
                } else {
                    this.unitsUsed = 0;
                    this.breakdown = {};
                }
            } catch (_) {
                // Tolérance si la table n'est pas encore créée dans un test unitaire isolé
            }
            this._loadedDateKey = key;
        })();

        try {
            await this._loadPromise;
        } finally {
            this._loadPromise = null;
        }
    }

    /**
     * Enregistre la consommation d'un appel API YouTube Data v3
     */
    async recordCall(endpoint, customUnits = null, nowMs = Date.now()) {
        await this.ensureLoaded(nowMs);
        this._rolloverIfNeeded(nowMs);

        const cost = customUnits !== null
            ? Number(customUnits)
            : (ENDPOINT_COSTS[endpoint] || 1);
        if (!Number.isFinite(cost) || cost <= 0) return this.unitsUsed;

        this.unitsUsed += cost;
        this.breakdown[endpoint] = (this.breakdown[endpoint] || 0) + cost;
        this._dirty = true;
        this._scheduleFlush();
        return this.unitsUsed;
    }

    _scheduleFlush() {
        if (!this.db || typeof this.db.run !== 'function') return;
        if (this._flushTimer) return;

        this._flushTimer = setTimeout(() => {
            this._flushTimer = null;
            this.flush().catch((err) => Logger.warn('[YOUTUBE-QUOTA] Échec persistance quota :', err.message));
        }, 1500);
        if (typeof this._flushTimer.unref === 'function') {
            this._flushTimer.unref();
        }
    }

    async flush() {
        if (this._flushTimer) {
            clearTimeout(this._flushTimer);
            this._flushTimer = null;
        }
        if (!this._dirty || !this.db || typeof this.db.run !== 'function') return;
        this._dirty = false;

        const dateKey = this.currentDateKey;
        const units = this.unitsUsed;
        const breakdownJson = JSON.stringify(this.breakdown);

        await this.db.run(
            `INSERT INTO youtube_quota_usage (quota_date, units_used, calls_breakdown_json, updated_at)
             VALUES (?, ?, ?, CURRENT_TIMESTAMP)
             ON CONFLICT(quota_date)
             DO UPDATE SET units_used = MAX(youtube_quota_usage.units_used, excluded.units_used),
                           calls_breakdown_json = excluded.calls_breakdown_json,
                           updated_at = CURRENT_TIMESTAMP`,
            [dateKey, units, breakdownJson]
        );
    }

    isHardLimitReached(nowMs = Date.now()) {
        this._rolloverIfNeeded(nowMs);
        return this.unitsUsed >= Math.floor(this.dailyLimit * HARD_STOP_RATIO);
    }

    /**
     * Calcule le prochain délai de scrutation (ms) selon 4 vitesses d'activité et le budget cible (ex: 9h pour 8–10h/j)
     * @param {Object} params
     * @param {number} params.newMessagesCount - Nombre de nouveaux messages reçus sur ce tick
     * @param {number} params.silenceDurationMs - Temps écoulé depuis le dernier message YouTube reçu
     * @param {number} [params.apiSuggestedMs=0] - pollingIntervalMillis renvoyé par Google
     * @param {number} [params.targetHours=9] - Durée quotidienne cible de direct (4, 6, 9, 12)
     * @param {number} [params.sessionElapsedMs=0] - Temps déjà diffusé sur la session courante
     * @param {number} [params.nowMs=Date.now()]
     */
    computeNextPollDelay({
        newMessagesCount = 0,
        silenceDurationMs = 0,
        apiSuggestedMs = 0,
        targetHours = 9,
        sessionElapsedMs = 0,
        nowMs = Date.now()
    } = {}) {
        this._rolloverIfNeeded(nowMs);

        if (this.isHardLimitReached(nowMs)) {
            return { delayMs: null, tier: 'quota_hard_stop' };
        }

        const safeTargetHours = YouTubeQuotaGovernor.normalizeTargetHours(targetHours);

        // 1. Courbe d'activité à 4 vitesses (optimisée pour les lives longs avec périodes calmes)
        let activityDelayMs;
        let tier;

        const burstFloorMs = safeTargetHours <= 4 ? 8000 : (safeTargetHours <= 6 ? 10000 : 12000);
        const normalFloorMs = safeTargetHours <= 4 ? 12000 : (safeTargetHours <= 6 ? 14000 : 16000);

        if (newMessagesCount >= 3) {
            // Vitesse 1 : Rafale de messages
            activityDelayMs = burstFloorMs;
            tier = 'burst';
        } else if (newMessagesCount >= 1 || silenceDurationMs < 90 * 1000) {
            // Vitesse 2 : Discussion active ou message récent (< 90s)
            activityDelayMs = normalFloorMs;
            tier = 'active';
        } else if (silenceDurationMs < 3 * 60 * 1000) {
            // Vitesse 3 : Accalmie (90s à 3 min sans message)
            activityDelayMs = 28000;
            tier = 'calm';
        } else if (silenceDurationMs < 10 * 60 * 1000) {
            // Vitesse 4a : Sommeil léger (3 à 10 min de silence -> 400 pts/h)
            activityDelayMs = 45000;
            tier = 'idle';
        } else {
            // Vitesse 4b : Veille prolongée (>= 10 min de silence -> 300 pts/h)
            activityDelayMs = 60000;
            tier = 'deep_idle';
        }

        // 2. Régulateur dynamique de budget (Budget Pacer) avec crédit de réactivité (Burst Allowance) :
        //    laisse les vitesses rapides (12s / 16s) s'exprimer librement tant que la consommation cumulée
        //    reste dans l'enveloppe horaire prévue, et ne bride que si une activité continue menace la fin du marathon.
        const pollingBudgetPool = Math.max(1000, this.dailyLimit - this.reserveUnits);
        const elapsedHours = Math.max(0, sessionElapsedMs / (3600 * 1000));
        const nominalRatePerHour = pollingBudgetPool / safeTargetHours;
        const burstAllowanceUnits = 1200;
        const expectedUnitsAtThisPoint = (Math.min(safeTargetHours, elapsedHours) * nominalRatePerHour) + burstAllowanceUnits;

        let finalDelayMs = activityDelayMs;
        if (this.unitsUsed > expectedUnitsAtThisPoint || this.unitsUsed > (pollingBudgetPool * 0.78)) {
            const remainingPollingUnits = Math.max(250, pollingBudgetPool - this.unitsUsed);
            const remainingTargetHours = Math.max(2, safeTargetHours - Math.min(safeTargetHours - 2, elapsedHours));
            const allowedUnitsPerHour = remainingPollingUnits / remainingTargetHours;
            const costPerPoll = ENDPOINT_COSTS['liveChatMessages.list'];
            const maxCallsPerHour = Math.max(60, allowedUnitsPerHour / costPerPoll);
            const budgetFloorMs = Math.ceil((3600 * 1000) / maxCallsPerHour);

            if (budgetFloorMs > activityDelayMs) {
                finalDelayMs = Math.min(60000, budgetFloorMs);
                tier = 'paced';
            }
        }

        // Respect strict du délai minimal imposé par YouTube
        if (Number.isFinite(apiSuggestedMs) && apiSuggestedMs > finalDelayMs) {
            finalDelayMs = apiSuggestedMs;
        }

        return {
            delayMs: Math.min(60000, Math.max(8000, Math.round(finalDelayMs))),
            tier
        };
    }

    async getSnapshot(targetHours = 9, nowMs = Date.now()) {
        await this.ensureLoaded(nowMs);
        this._rolloverIfNeeded(nowMs);

        const safeTargetHours = YouTubeQuotaGovernor.normalizeTargetHours(targetHours);
        const remaining = Math.max(0, this.dailyLimit - this.unitsUsed);
        const percentUsed = Math.min(100, Math.round((this.unitsUsed / this.dailyLimit) * 100));

        return {
            quotaDate: this.currentDateKey,
            unitsUsed: this.unitsUsed,
            dailyLimit: this.dailyLimit,
            remainingUnits: remaining,
            percentUsed,
            targetHours: safeTargetHours,
            hardStopReached: this.isHardLimitReached(nowMs),
            nextResetAt: YouTubeQuotaGovernor.getNextPacificResetTimestamp(nowMs)
        };
    }
}

// Instance partagée par défaut au niveau du processus (quota projet Google Cloud partagé)
let sharedGovernor = null;
YouTubeQuotaGovernor.getShared = function (db) {
    if (!sharedGovernor) {
        sharedGovernor = new YouTubeQuotaGovernor(db);
    } else if (db && !sharedGovernor.db) {
        sharedGovernor.db = db;
    }
    return sharedGovernor;
};

YouTubeQuotaGovernor._resetSharedForTests = function () {
    if (sharedGovernor && sharedGovernor._flushTimer) {
        clearTimeout(sharedGovernor._flushTimer);
    }
    sharedGovernor = null;
};

module.exports = YouTubeQuotaGovernor;

document.addEventListener("DOMContentLoaded", async () => {
    await appCore.isReady;

    const grid = document.getElementById('platform-grid');
    const template = document.getElementById('platform-card-template');

    if (!grid || !template) return;

    for (const [platformId, config] of Object.entries(appCore.platforms)) {
        const clone = document.importNode(template.content, true);
        const card = clone.querySelector('.platform-manage-card');

        card.id = `card-${platformId}`;
        card.querySelector('.platform-name').textContent = config.displayName;

        const icon = card.querySelector('.platform-icon');
        icon.classList.add(config.icon);
        icon.style.backgroundColor = config.color;

        card.querySelector('.platform-status').id = `status-${platformId}`;
        card.querySelector('.platform-account-label').id = `account-${platformId}`;
        card.querySelector('.platform-error-banner').id = `error-banner-${platformId}`;
        card.querySelector('.toggle-box').id = `toggle-box-${platformId}`;
        card.querySelector('.platform-toggle').id = `toggle-${platformId}`;
        card.querySelector('.toggle-help-text').id = `toggle-help-${platformId}`;
        card.querySelector('.platform-auth-btn').id = `auth-btn-${platformId}`;
        card.querySelector('.platform-disconnect-btn').id = `disconnect-btn-${platformId}`;

        if (platformId === 'youtube') {
            const ytPanel = card.querySelector('.youtube-quota-panel');
            ytPanel.id = 'youtube-quota-panel';
        }

        appCore.i18n.translateDOM(card);
        grid.appendChild(clone);

        await refreshPlatformRow(platformId);
    }
});

function renderYouTubeQuotaPanel(data) {
    const panel = document.getElementById('youtube-quota-panel');
    if (!panel) return;

    if (!data.hasTokens || !data.quota) {
        panel.classList.add('hidden');
        return;
    }

    panel.classList.remove('hidden');
    const q = data.quota;
    const valuesEl = panel.querySelector('.quota-values');
    const fillEl = panel.querySelector('.quota-progress-fill');
    const resetEl = panel.querySelector('.quota-reset-note');
    const selectEl = panel.querySelector('.quota-profile-select');
    const rescanBtn = panel.querySelector('.btn-rescan-youtube');

    const usedFmt = Number(q.unitsUsed || 0).toLocaleString(navigator.language);
    const limitFmt = Number(q.dailyLimit || 10000).toLocaleString(navigator.language);
    valuesEl.textContent = `${usedFmt} / ${limitFmt} (${q.percentUsed || 0}%)`;

    fillEl.style.width = `${Math.min(100, Math.max(0, q.percentUsed || 0))}%`;
    fillEl.classList.remove('warn', 'danger');
    if (q.percentUsed >= 90) fillEl.classList.add('danger');
    else if (q.percentUsed >= 70) fillEl.classList.add('warn');

    if (q.nextResetAt) {
        const resetTime = appCore.time.formatTime(q.nextResetAt);
        resetEl.textContent = appCore.i18n.t('platforms.quota_reset_at').replace('{time}', resetTime);
    }

    if (selectEl) {
        selectEl.value = String(q.targetHours || 9);
        if (!selectEl.dataset.wired) {
            selectEl.dataset.wired = 'true';
            selectEl.addEventListener('change', async (e) => {
                try {
                    const res = await fetch('/api/platforms/youtube/quota-profile', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ targetHours: Number(e.target.value) })
                    });
                    if (!res.ok) throw new Error("Échec de sauvegarde du profil quota");
                    const updated = await res.json();
                    if (updated.quota) renderYouTubeQuotaPanel({ hasTokens: true, isEnabled: data.isEnabled, quota: updated.quota });
                    appCore.showToast(appCore.i18n.t('platforms.toast_quota_profile_saved'));
                } catch (err) {
                    appCore.showToast(err.message, true);
                }
            });
        }
    }

    if (rescanBtn) {
        rescanBtn.disabled = !data.isEnabled;
        if (!rescanBtn.dataset.wired) {
            rescanBtn.dataset.wired = 'true';
            rescanBtn.addEventListener('click', async () => {
                rescanBtn.disabled = true;
                try {
                    const res = await fetch('/api/platforms/youtube/rescan', { method: 'POST' });
                    const result = await res.json();
                    if (!res.ok) {
                        appCore.showToast(result.error || appCore.i18n.t('global.error'), true);
                        return;
                    }
                    if (result.quota) {
                        renderYouTubeQuotaPanel({ hasTokens: true, isEnabled: true, quota: result.quota });
                    }
                    if (result.found) {
                        appCore.showToast(appCore.i18n.t('platforms.toast_rescan_found'));
                    } else {
                        appCore.showToast(appCore.i18n.t('platforms.toast_rescan_empty'), true);
                    }
                } catch (err) {
                    appCore.showToast(err.message, true);
                } finally {
                    await refreshPlatformRow('youtube');
                }
            });
        }
    }
}

/**
 * ⚡ Fonction globale utilisée par la Pop-up (oauth-success.html) pour actualiser la page parente
 */
window.refreshPlatformRow = async function (platform) {
    const statusBadge = document.getElementById(`status-${platform}`);
    const accountLabel = document.getElementById(`account-${platform}`);
    const errorBanner = document.getElementById(`error-banner-${platform}`);
    const toggleBox = document.getElementById(`toggle-box-${platform}`);
    const toggleInput = document.getElementById(`toggle-${platform}`);
    const toggleHelp = document.getElementById(`toggle-help-${platform}`);
    const authBtn = document.getElementById(`auth-btn-${platform}`);
    const disconnectBtn = document.getElementById(`disconnect-btn-${platform}`);

    if (!statusBadge || !toggleInput || !authBtn || !disconnectBtn) return;

    try {
        const response = await fetch(`/api/platforms/status/${platform}`);
        const data = await response.json();

        if (data.hasTokens) {
            const isPaused = !data.isEnabled;

            if (accountLabel) {
                if (data.accountLabel) {
                    accountLabel.textContent = data.accountLabel;
                    accountLabel.classList.remove('hidden');
                } else {
                    accountLabel.classList.add('hidden');
                }
            }

            if (data.authError) {
                statusBadge.textContent = appCore.i18n.t('platforms.status_reauth_required');
                statusBadge.className = "status-indicator-badge status-error";
                if (errorBanner) errorBanner.classList.remove('hidden');
            } else if (isPaused) {
                statusBadge.textContent = appCore.i18n.t('platforms.status_paused');
                statusBadge.className = "status-indicator-badge status-paused";
                if (errorBanner) errorBanner.classList.add('hidden');
            } else {
                statusBadge.textContent = appCore.i18n.t('platforms.status_connected');
                statusBadge.className = "status-indicator-badge status-connected";
                if (errorBanner) errorBanner.classList.add('hidden');
            }

            // Interrupteur « Mettre les directs en pause » : coché = en pause (!isEnabled)
            toggleInput.disabled = false;
            toggleInput.checked = isPaused;
            if (toggleBox) toggleBox.classList.toggle('is-paused', isPaused);
            if (toggleHelp) {
                toggleHelp.textContent = isPaused
                    ? appCore.i18n.t('platforms.toggle_help_paused')
                    : appCore.i18n.t('platforms.toggle_help_active');
            }

            authBtn.textContent = appCore.i18n.t('platforms.btn_refresh');
            authBtn.onclick = () => openOAuthPopup(platform);
            
            disconnectBtn.classList.remove('hidden');
            disconnectBtn.onclick = () => disconnectPlatform(platform);
        } else {
            statusBadge.textContent = appCore.i18n.t('platforms.status_disconnected');
            statusBadge.className = "status-indicator-badge status-disconnected";

            if (accountLabel) accountLabel.classList.add('hidden');
            if (errorBanner) errorBanner.classList.add('hidden');

            toggleInput.disabled = true;
            toggleInput.checked = false;
            if (toggleBox) toggleBox.classList.remove('is-paused');
            if (toggleHelp) {
                toggleHelp.textContent = appCore.i18n.t('platforms.toggle_help_active');
            }

            authBtn.textContent = appCore.i18n.t('platforms.btn_connect');
            authBtn.onclick = () => openOAuthPopup(platform);
            
            disconnectBtn.classList.add('hidden');
        }

        if (platform === 'youtube') {
            renderYouTubeQuotaPanel(data);
        }

        if (!toggleInput.dataset.wired) {
            toggleInput.dataset.wired = "true";
            toggleInput.addEventListener('change', async (e) => {
                const wantsPause = e.target.checked;
                const enabled = !wantsPause;
                try {
                    const toggleResponse = await fetch('/api/platforms/toggle', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ platform, enabled })
                    });
                    if (!toggleResponse.ok) throw new Error("Impossible de changer le statut");

                    const toastKey = wantsPause ? 'platforms.toast_paused' : 'platforms.toast_resumed';
                    appCore.showToast(appCore.i18n.t(toastKey).replace('{platform}', platform.toUpperCase()));
                    await refreshPlatformRow(platform);
                } catch (err) {
                    console.error(err);
                    e.target.checked = !wantsPause;
                    appCore.showToast(err.message, true);
                }
            });
        }
    } catch (err) {
        console.error(`[UI-Platforms] Erreur d'analyse sur ${platform} :`, err.message);
    }
}

function openOAuthPopup(platform) {
    const width = 520;
    const height = 720;
    const left = (window.innerWidth / 2) - (width / 2) + window.screenX;
    const top = (window.innerHeight / 2) - (height / 2) + window.screenY;
    
    window.open(
        `/api/platforms/auth-url/${platform}`, 
        'OAuth', 
        `width=${width},height=${height},top=${top},left=${left},toolbar=no,menubar=no,scrollbars=yes,resizable=yes`
    );
}

async function disconnectPlatform(platform) {
    const confirmMsg = appCore.i18n.t('platforms.confirm_remove').replace('{platform}', platform.toUpperCase());
    if (!confirm(confirmMsg)) return;
    
    try {
        const response = await fetch(`/api/platforms/${platform}`, { method: 'DELETE' });
        if (response.ok) {
            const toastMsg = appCore.i18n.t('platforms.toast_remove_success').replace('{platform}', platform.toUpperCase());
            appCore.showToast(toastMsg);
            refreshPlatformRow(platform);
        }
    } catch (e) {
        console.error("Erreur de déconnexion", e);
    }
}
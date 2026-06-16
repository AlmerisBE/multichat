document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady;

    const passwordForm = document.getElementById('password-form');
    const btnSetup2FA = document.getElementById('btn-setup-2fa');
    const btnDisable2FA = document.getElementById('btn-disable-2fa');
    const zone2FA = document.getElementById('2fa-setup-zone');
    const formVerify2FA = document.getElementById('2fa-verify-form');

    async function loadSecurityStatus() {
        try {
            const res = await fetch('/api/profile/security');
            const data = await res.json();

            if (data.is_totp_enabled) {
                btnSetup2FA.classList.add('hidden');
                btnDisable2FA.classList.remove('hidden');
            } else {
                btnSetup2FA.classList.remove('hidden');
                btnDisable2FA.classList.add('hidden');
            }
        } catch (e) { console.error("Impossible de charger le statut de sécurité."); }
    }

    passwordForm.addEventListener('submit', async (e) => {
        e.preventDefault();

        const currentPassword = document.getElementById('current-password').value;
        const newPassword = document.getElementById('new-password').value;
        const confirmPassword = document.getElementById('confirm-password').value;

        if (newPassword !== confirmPassword) {
            return appCore.showToast(appCore.i18n.t('global.error'), true);
        }

        try {
            const res = await fetch('/api/profile/password', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ currentPassword, newPassword })
            });

            if (res.ok) {
                // ⚡ Traduction du Toast
                appCore.showToast(appCore.i18n.t('global.toast_save_success'));
                passwordForm.reset();
            } else {
                const data = await res.json();
                throw new Error(data.error || appCore.i18n.t('global.error'));
            }
        } catch (e) { appCore.showToast(e.message, true); }
    });

    // ... (Le reste du code concernant l'A2F reste strictement identique)
    btnSetup2FA.addEventListener('click', async () => {
        try {
            const res = await fetch('/api/profile/2fa/generate', { method: 'POST' });
            const data = await res.json();

            if (!res.ok) throw new Error(data.error || "Erreur serveur lors de la génération.");

            document.getElementById('2fa-qrcode').src = data.qrCodeImage;
            document.getElementById('2fa-secret-text').textContent = data.secret;

            btnSetup2FA.classList.add('hidden');
            zone2FA.classList.remove('hidden');
            appCore.i18n.translateDOM(zone2FA);
        } catch (e) { appCore.showToast(e.message, true); }
    });

    formVerify2FA.addEventListener('submit', async (e) => {
        e.preventDefault();
        const token = document.getElementById('2fa-token').value;
        try {
            const res = await fetch('/api/profile/2fa/enable', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token })
            });
            if (res.ok) {
                appCore.showToast(appCore.i18n.t('global.toast_save_success'));
                zone2FA.classList.add('hidden');
                btnDisable2FA.classList.remove('hidden');
                document.getElementById('2fa-token').value = '';
            } else {
                const data = await res.json();
                appCore.showToast(data.error, true);
            }
        } catch (e) { appCore.showToast(appCore.i18n.t('global.error'), true); }
    });

    btnDisable2FA.addEventListener('click', async () => {
        if (!confirm("Voulez-vous vraiment désactiver la protection A2F ?")) return;
        try {
            const res = await fetch('/api/profile/2fa', { method: 'DELETE' });
            if (!res.ok) throw new Error("Erreur serveur.");

            appCore.showToast(appCore.i18n.t('global.toast_save_success'));
            btnDisable2FA.classList.add('hidden');
            btnSetup2FA.classList.remove('hidden');
        } catch (e) { appCore.showToast(e.message, true); }
    });

    // --- GESTION DE LA CLÉ WIDGET OBS ---
    const widgetKeyInput = document.getElementById('widget-key-input');
    const btnRevealKey = document.getElementById('btn-reveal-key');
    const btnCopyKey = document.getElementById('btn-copy-key');
    const btnRegenerateKey = document.getElementById('btn-regenerate-key');

    async function loadWidgetKey() {
        try {
            const res = await fetch('/api/profile/widget-key');
            if (res.ok) {
                const data = await res.json();
                widgetKeyInput.value = data.key;
            }
        } catch (e) { console.error("Erreur chargement clé widget", e); }
    }

    btnRevealKey.addEventListener('click', () => {
        if (widgetKeyInput.type === 'password') {
            widgetKeyInput.type = 'text';
        } else {
            widgetKeyInput.type = 'password';
        }
    });

    btnCopyKey.addEventListener('click', () => {
        if (!widgetKeyInput.value) return;
        navigator.clipboard.writeText(widgetKeyInput.value).then(() => {
            appCore.showToast(appCore.i18n.t('global.toast_save_success'));
        });
    });

    btnRegenerateKey.addEventListener('click', async () => {
        if (!confirm(appCore.i18n.t('security.confirm_regenerate'))) return;

        try {
            const res = await fetch('/api/profile/widget-key/regenerate', { method: 'POST' });
            if (res.ok) {
                const data = await res.json();
                widgetKeyInput.value = data.key;
                widgetKeyInput.type = 'password'; // Re-masque la clé par sécurité
                appCore.showToast(appCore.i18n.t('global.toast_save_success'));
            } else {
                throw new Error("Erreur serveur.");
            }
        } catch (e) {
            appCore.showToast(appCore.i18n.t('global.error'), true);
        }
    });

    loadWidgetKey(); // Lancement du chargement de la clé

    loadSecurityStatus();
});
document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady;

    const passwordForm = document.getElementById('password-form');
    const btnSetup2FA = document.getElementById('btn-setup-2fa');
    const btnDisable2FA = document.getElementById('btn-disable-2fa');
    const zone2FA = document.getElementById('2fa-setup-zone');
    const formVerify2FA = document.getElementById('2fa-verify-form');

    // --- 0. Chargement de l'état de sécurité ---
    async function loadSecurityStatus() {
        try {
            const res = await fetch('/api/profile/security');
            const data = await res.json();
            
            // Affiche le bon bouton au chargement de la page
            if (data.is_totp_enabled) {
                btnSetup2FA.classList.add('hidden');
                btnDisable2FA.classList.remove('hidden');
            } else {
                btnSetup2FA.classList.remove('hidden');
                btnDisable2FA.classList.add('hidden');
            }
        } catch (e) { console.error("Impossible de charger le statut de sécurité."); }
    }

    // --- 1. Changement du mot de passe ---
    passwordForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        
        const currentPassword = document.getElementById('current-password').value;
        const newPassword = document.getElementById('new-password').value;
        const confirmPassword = document.getElementById('confirm-password').value;

        if (newPassword !== confirmPassword) {
            return appCore.showToast("Les nouveaux mots de passe ne correspondent pas.", true);
        }

        try {
            const res = await fetch('/api/profile/password', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ currentPassword, newPassword })
            });

            if (res.ok) {
                appCore.showToast("Mot de passe modifié !");
                passwordForm.reset();
            } else {
                const data = await res.json();
                throw new Error(data.error || "Erreur de sécurité.");
            }
        } catch (e) { appCore.showToast(e.message, true); }
    });

    // --- 2. Génération du secret A2F ---
    btnSetup2FA.addEventListener('click', async () => {
        try {
            const res = await fetch('/api/profile/2fa/generate', { method: 'POST' });
            const data = await res.json();
            
            if (!res.ok) throw new Error(data.error || "Erreur serveur lors de la génération.");
            
            document.getElementById('2fa-qrcode').src = data.qrCodeImage;
            document.getElementById('2fa-secret-text').textContent = data.secret;
            
            btnSetup2FA.classList.add('hidden');
            zone2FA.classList.remove('hidden');

            // ⚡ RE-RENDU : On demande au moteur i18n d'injecter le placeholder traduit dans la zone qui vient d'apparaître
            appCore.i18n.translateDOM(zone2FA);

        } catch (e) { 
            appCore.showToast(e.message, true); 
        }
    });

    // --- 3. Validation de l'A2F ---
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
                appCore.showToast("A2F activé avec succès !");
                zone2FA.classList.add('hidden');
                btnDisable2FA.classList.remove('hidden');
                document.getElementById('2fa-token').value = '';
            } else {
                const data = await res.json();
                appCore.showToast(data.error, true);
            }
        } catch (e) { appCore.showToast("Erreur validation", true); }
    });

    // --- 4. Désactivation de l'A2F ---
    btnDisable2FA.addEventListener('click', async () => {
        if (!confirm("Voulez-vous vraiment désactiver la protection A2F ?")) return;
        try {
            const res = await fetch('/api/profile/2fa', { method: 'DELETE' });
            if (!res.ok) throw new Error("Erreur serveur.");
            
            appCore.showToast("A2F désactivé.");
            btnDisable2FA.classList.add('hidden');
            btnSetup2FA.classList.remove('hidden');
        } catch (e) { appCore.showToast(e.message, true); }
    });

    // Initialisation au chargement de la page
    loadSecurityStatus();
});
document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady;

    const profileForm = document.getElementById('profile-form');
    const passwordForm = document.getElementById('password-form');
    const avatarInput = document.getElementById('avatar-input');
    const avatarPreview = document.getElementById('avatar-preview');
    const btnSetup2FA = document.getElementById('btn-setup-2fa');
    const btnDisable2FA = document.getElementById('btn-disable-2fa');
    const zone2FA = document.getElementById('2fa-setup-zone');
    const formVerify2FA = document.getElementById('2fa-verify-form');
    
    let currentAvatarBase64 = '';

    // 1. Charger les données au démarrage
    async function loadProfile() {
        try {
            const res = await fetch('/api/profile');
            const data = await res.json();

            document.getElementById('first-name').value = data.first_name || '';
            document.getElementById('last-name').value = data.last_name || '';
            document.getElementById('email').value = data.email || '';
            document.getElementById('phone').value = data.phone || '';

            if (data.avatar) {
                currentAvatarBase64 = data.avatar;
                avatarPreview.innerHTML = `<img src="${data.avatar}" alt="Avatar">`;
            }
        } catch (e) { console.error("Erreur de chargement du profil :", e); }
    }

    // 2. Gestion de l'upload de l'avatar (Conversion en Base64)
    avatarInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (event) => {
            currentAvatarBase64 = event.target.result;
            avatarPreview.innerHTML = `<img src="${currentAvatarBase64}" alt="Avatar">`;
        };
        reader.readAsDataURL(file);
    });

    // 3. Sauvegarde des infos personnelles
    profileForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const payload = {
            first_name: document.getElementById('first-name').value,
            last_name: document.getElementById('last-name').value,
            email: document.getElementById('email').value,
            phone: document.getElementById('phone').value,
            avatar: currentAvatarBase64
        };

        try {
            const res = await fetch('/api/profile', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            if (res.ok) appCore.showToast("Profil mis à jour avec succès !");
            else throw new Error("Erreur de sauvegarde.");
        } catch (e) { appCore.showToast(e.message, true); }
    });

    // 4. Changement du mot de passe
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

    btnSetup2FA.addEventListener('click', async () => {
        try {
            const res = await fetch('/api/profile/2fa/generate', { method: 'POST' });
            const data = await res.json();
            
            document.getElementById('2fa-qrcode').src = data.qrCodeImage;
            document.getElementById('2fa-secret-text').textContent = data.secret;
            
            btnSetup2FA.classList.add('hidden');
            zone2FA.classList.remove('hidden');
        } catch (e) { appCore.showToast("Erreur génération A2F", true); }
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
                appCore.showToast("A2F activé avec succès !");
                zone2FA.classList.add('hidden');
                btnDisable2FA.classList.remove('hidden');
            } else {
                const data = await res.json();
                appCore.showToast(data.error, true);
            }
        } catch (e) { appCore.showToast("Erreur validation", true); }
    });

    btnDisable2FA.addEventListener('click', async () => {
        if (!confirm("Voulez-vous vraiment désactiver la protection A2F ?")) return;
        try {
            await fetch('/api/profile/2fa', { method: 'DELETE' });
            appCore.showToast("A2F désactivé.");
            btnDisable2FA.classList.add('hidden');
            btnSetup2FA.classList.remove('hidden');
        } catch (e) { appCore.showToast("Erreur désactivation", true); }
    });

    loadProfile();
});
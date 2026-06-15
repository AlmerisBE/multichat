document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady;

    const profileForm = document.getElementById('profile-form');
    const avatarInput = document.getElementById('avatar-input');
    const avatarPreview = document.getElementById('avatar-preview');
    
    let currentAvatarBase64 = '';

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
            // ⚡ Traduction du Toast
            if (res.ok) appCore.showToast(appCore.i18n.t('global.toast_save_success'));
            else throw new Error(appCore.i18n.t('global.error'));
        } catch (e) { appCore.showToast(e.message, true); }
    });

    loadProfile();
});
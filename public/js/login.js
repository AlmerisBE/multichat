document.addEventListener('DOMContentLoaded', () => {
    let isRegisterMode = false;
    const form = document.getElementById('login-form');
    const formBtn = document.getElementById('btn-submit');
    const errorBox = document.getElementById('error-box');
    const successBox = document.getElementById('success-box');
    
    const cardTitle = document.getElementById('card-title');
    const cardSubtitle = document.getElementById('card-subtitle');
    const toggleText = document.getElementById('toggle-text');
    const toggleLink = document.getElementById('toggle-mode-link');

    // Bascule entre Login et Register
    toggleLink.addEventListener('click', () => {
        isRegisterMode = !isRegisterMode;
        errorBox.style.display = 'none';
        successBox.style.display = 'none';
        form.reset();

        if (isRegisterMode) {
            cardTitle.textContent = "Initialisation";
            cardSubtitle.textContent = "Création du compte Administrateur";
            formBtn.textContent = "Créer le compte";
            toggleText.textContent = "Déjà un compte ?";
            toggleLink.textContent = "Se connecter";
        } else {
            cardTitle.textContent = "MultiChat Almeris";
            cardSubtitle.textContent = "Console de Supervision Sécurisée";
            formBtn.textContent = "Entrer dans le HUB";
            toggleText.textContent = "Première utilisation ?";
            toggleLink.textContent = "Créer un compte";
        }
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        
        const username = document.getElementById('username').value;
        const password = document.getElementById('password').value;
        const rememberElement = document.getElementById('remember');
        const remember = rememberElement ? rememberElement.checked : false;

        errorBox.style.display = 'none';
        successBox.style.display = 'none';
        formBtn.disabled = true;

        // Choix de l'API selon le mode actif
        const apiUrl = isRegisterMode ? '/api/auth/register' : '/api/auth/login';

        try {
            const response = await fetch(apiUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password, remember })
            });

            const data = await response.json();

            if (response.ok && data.success) {
                if (isRegisterMode) {
                    successBox.textContent = "Compte créé avec succès ! Bascule vers la connexion...";
                    successBox.style.display = 'block';
                    setTimeout(() => {
                        toggleLink.click(); // Rebascule automatiquement sur l'écran de login
                        formBtn.disabled = false;
                    }, 2000);
                } else {
                    window.location.href = '/'; // Redirection vers le HUB
                }
            } else {
                throw new Error(data.error || "Une erreur est survenue.");
            }
        } catch (err) {
            errorBox.textContent = err.message;
            errorBox.style.display = 'block';
            formBtn.disabled = false;
        }
    });
});
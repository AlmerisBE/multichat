document.addEventListener('DOMContentLoaded', () => {
    // ⚡ INITIALISATION DE LA LANGUE SUR LA PAGE DE LOGIN
    const currentLang = localStorage.getItem('focal_lang') || navigator.language.split('-')[0] || 'fr';
    const loginSelect = document.getElementById('login-lang-select');
    
    if (loginSelect) {
        loginSelect.value = currentLang;
        loginSelect.addEventListener('change', (e) => {
            localStorage.setItem('focal_lang', e.target.value);
            window.location.reload(); // Recharge pour que les futurs dictionnaires s'appliquent
        });
    }

    let currentMode = 'login'; // Modes possibles : 'login', 'register', '2fa', 'forgot', 'reset'
    
    const form = document.getElementById('login-form');
    const formBtn = document.getElementById('btn-submit');
    const errorBox = document.getElementById('error-box');
    const successBox = document.getElementById('success-box');
    
    // Éléments du DOM
    const cardTitle = document.getElementById('card-title');
    const cardSubtitle = document.getElementById('card-subtitle');
    const toggleLink = document.getElementById('toggle-mode-link');
    const toggleText = document.getElementById('toggle-text');
    const forgotLink = document.getElementById('forgot-pwd-link');
    
    // Groupes de champs
    const emailGroup = document.getElementById('email-group');
    const usernameGroup = document.getElementById('username-group');
    const passwordGroup = document.getElementById('password-group');
    const rememberGroup = document.getElementById('remember-group');
    const credsStep = document.getElementById('credentials-step');
    const twoFaStep = document.getElementById('2fa-step');

    // Détection si on arrive depuis un lien de réinitialisation d'email
    const urlParams = new URLSearchParams(window.location.search);
    const resetToken = urlParams.get('reset_token');

    // Initialisation
    if (resetToken) setMode('reset');
    else setMode('login');

    // Gestionnaires de liens (Transitions)
    toggleLink.addEventListener('click', () => {
        if (currentMode === 'login') setMode('register');
        else setMode('login');
    });

    if (forgotLink) {
        forgotLink.addEventListener('click', (e) => {
            e.preventDefault();
            setMode('forgot');
        });
    }

    // Moteur d'interface (Gère l'affichage selon l'état actuel)
    function setMode(mode) {
        currentMode = mode;
        errorBox.style.display = 'none';
        successBox.style.display = 'none';
        form.reset();

        // Réinitialisation de l'affichage par défaut
        credsStep.classList.remove('hidden');
        twoFaStep.classList.add('hidden');
        emailGroup.style.display = 'none';
        usernameGroup.style.display = 'block';
        passwordGroup.style.display = 'block';
        rememberGroup.style.display = 'flex';
        if (forgotLink) forgotLink.style.display = 'none';
        document.querySelector('.toggle-mode-container').classList.remove('hidden');

        if (mode === 'login') {
            cardTitle.textContent = "Focal";
            cardSubtitle.textContent = "Console de Supervision Sécurisée";
            formBtn.textContent = "Entrer dans le HUB";
            toggleText.textContent = "Première utilisation ?";
            toggleLink.textContent = "Créer un compte";
            if (forgotLink) forgotLink.style.display = 'inline';

            // Interception du drapeau de validation d'email
            if (urlParams.get('verified') === 'true') {
                successBox.textContent = "Votre adresse email a été validée avec succès ! Vous pouvez maintenant entrer dans le HUB.";
                successBox.style.display = 'block';
                // On nettoie proprement l'URL de la barre d'adresse
                window.history.replaceState({}, document.title, "/login");
            }
        }
        else if (mode === 'register') {
            cardTitle.textContent = "Initialisation";
            cardSubtitle.textContent = "Création du compte Administrateur";
            formBtn.textContent = "Créer le compte";
            toggleText.textContent = "Déjà un compte ?";
            toggleLink.textContent = "Se connecter";
            emailGroup.style.display = 'block'; // L'email est requis ici !
        }
        else if (mode === '2fa') {
            credsStep.classList.add('hidden');
            twoFaStep.classList.remove('hidden');
            document.querySelector('.toggle-mode-container').classList.add('hidden');
            formBtn.textContent = "Valider le code";
            setTimeout(() => document.getElementById('totp-token').focus(), 100);
        }
        else if (mode === 'forgot') {
            cardTitle.textContent = "Mot de passe oublié";
            cardSubtitle.textContent = "Un lien de réinitialisation vous sera envoyé.";
            formBtn.textContent = "Envoyer le lien";
            usernameGroup.style.display = 'none';
            passwordGroup.style.display = 'none';
            rememberGroup.style.display = 'none';
            emailGroup.style.display = 'block';
            toggleText.textContent = "Retour à la";
            toggleLink.textContent = "Connexion";
        }
        else if (mode === 'reset') {
            cardTitle.textContent = "Nouveau mot de passe";
            cardSubtitle.textContent = "Saisissez un mot de passe robuste.";
            formBtn.textContent = "Modifier le mot de passe";
            usernameGroup.style.display = 'none';
            emailGroup.style.display = 'none';
            rememberGroup.style.display = 'none';
            document.querySelector('.toggle-mode-container').classList.add('hidden');
        }
    }

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        errorBox.style.display = 'none';
        successBox.style.display = 'none';
        formBtn.disabled = true;

        const payload = {
            username: document.getElementById('username').value,
            password: document.getElementById('password').value,
            email: document.getElementById('email') ? document.getElementById('email').value : '',
            remember: document.getElementById('remember')?.checked,
            website_url: document.getElementById('website_url') ? document.getElementById('website_url').value : '' // Honeypot
        };

        try {
            let res, data;

            if (currentMode === 'login') {
                res = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
                data = await res.json();
                if (res.ok && data.success) {
                    if (data.requires2FA) setMode('2fa');
                    else window.location.href = '/';
                } else throw new Error(data.error);
            } 
            else if (currentMode === '2fa') {
                const token = document.getElementById('totp-token').value;
                res = await fetch('/api/auth/login/2fa', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) });
                data = await res.json();
                if (res.ok && data.success) window.location.href = '/';
                else {
                    document.getElementById('totp-token').value = '';
                    throw new Error(data.error);
                }
            }
            else if (currentMode === 'register') {
                res = await fetch('/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
                data = await res.json();
                if (res.ok && data.success) {
                    successBox.textContent = "Compte créé ! Bascule vers la connexion...";
                    successBox.style.display = 'block';
                    setTimeout(() => setMode('login'), 2000);
                } else throw new Error(data.error);
            }
            else if (currentMode === 'forgot') {
                res = await fetch('/api/auth/forgot-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: payload.email }) });
                data = await res.json();
                if (res.ok) {
                    successBox.textContent = "Si cet email existe, un lien vous a été envoyé.";
                    successBox.style.display = 'block';
                } else throw new Error(data.error);
            }
            else if (currentMode === 'reset') {
                res = await fetch('/api/auth/reset-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: resetToken, password: payload.password }) });
                data = await res.json();
                if (res.ok) {
                    successBox.textContent = "Mot de passe modifié avec succès !";
                    successBox.style.display = 'block';
                    // On retire le token de l'URL pour ne pas bloquer les futures connexions
                    window.history.replaceState({}, document.title, "/login");
                    setTimeout(() => setMode('login'), 2000);
                } else throw new Error(data.error);
            }
        } catch (err) {
            errorBox.textContent = err.message || "Une erreur est survenue.";
            errorBox.style.display = 'block';
        } finally {
            formBtn.disabled = false;
        }
    });
});
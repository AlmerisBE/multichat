document.addEventListener('DOMContentLoaded', () => {
    const currentLang = localStorage.getItem('focal_lang') || navigator.language.split('-')[0] || 'fr';
    const loginSelect = document.getElementById('login-lang-select');

    if (loginSelect) {
        loginSelect.value = currentLang;
        loginSelect.addEventListener('change', (e) => {
            localStorage.setItem('focal_lang', e.target.value);
            window.location.reload();
        });
    }

    // Dictionnaire local enrichi pour l'écran autonome
    const localDic = {
        fr: {
            login_title: "Focal", login_sub: "Console de Supervision Sécurisée", login_btn: "Entrer dans le HUB", login_toggle: "Première utilisation ?", login_link: "Créer un compte",
            reg_title: "Initialisation", reg_sub: "Création du compte Administrateur", reg_btn: "Créer le compte", reg_toggle: "Déjà un compte ?", reg_link: "Se connecter",
            forgot_title: "Mot de passe oublié", forgot_sub: "Un lien de réinitialisation vous sera envoyé.", forgot_btn: "Envoyer le lien", forgot_toggle: "Retour à la", forgot_link: "Connexion",
            reset_title: "Nouveau mot de passe", reset_sub: "Saisissez un mot de passe robuste.", reset_btn: "Modifier le mot de passe",
            email_label: "Adresse Email", email_ph: "vous@exemple.com", user_label: "Identifiant", user_ph: "Votre nom d'utilisateur",
            pwd_label: "Mot de passe", pwd_ph: "••••••••", remember: "Se souvenir de moi", totp_label: "🔒 Code Authenticator (A2F)",
            nav_btn_back: "Retour à l'accueil"
        },
        en: {
            login_title: "Focal", login_sub: "Secure Supervision Console", login_btn: "Enter the HUB", login_toggle: "First time here?", login_link: "Create an account",
            reg_title: "Initialization", reg_sub: "Administrator Account Creation", reg_btn: "Create Account", reg_toggle: "Already have an account?", reg_link: "Sign In",
            forgot_title: "Forgot Password", forgot_sub: "A restoration link will be sent to your email.", forgot_btn: "Send Link", forgot_toggle: "Return to", forgot_link: "Sign In",
            reset_title: "New Password", reset_sub: "Enter a robust and secure password.", reset_btn: "Update Password",
            email_label: "Email Address", email_ph: "you@example.com", user_label: "Username", user_ph: "Your username",
            pwd_label: "Password", pwd_ph: "••••••••", remember: "Remember me", totp_label: "🔒 Authenticator Code (2FA)",
            nav_btn_back: "Back to Home"
        }
    };

    const lang = localDic[currentLang] ? currentLang : 'fr';
    const t = localDic[lang];

    // ⚡ TRADUCTION DU HEADER NOUVELLEMENT INJECTÉ
    const navBtnBack = document.getElementById('nav-btn-back');
    if (navBtnBack) navBtnBack.textContent = t.nav_btn_back;

    // ⚡ TRADUCTION DES LABELS ET PLACEHOLDERS STATIQUES
    document.querySelector('label[for="email"]').textContent = t.email_label;
    document.getElementById('email').placeholder = t.email_ph;
    document.querySelector('label[for="username"]').textContent = t.user_label;
    document.getElementById('username').placeholder = t.user_ph;
    document.querySelector('label[for="password"]').textContent = t.pwd_label;
    document.getElementById('password').placeholder = t.pwd_ph;
    document.querySelector('label[for="remember"]').textContent = t.remember;
    document.querySelector('label[for="totp-token"]').textContent = t.totp_label;

    let currentMode = 'login';
    const form = document.getElementById('login-form');
    const formBtn = document.getElementById('btn-submit');
    const errorBox = document.getElementById('error-box');
    const successBox = document.getElementById('success-box');

    const cardTitle = document.getElementById('card-title');
    const cardSubtitle = document.getElementById('card-subtitle');
    const toggleLink = document.getElementById('toggle-mode-link');
    const toggleText = document.getElementById('toggle-text');
    const forgotLink = document.getElementById('forgot-pwd-link');

    const emailGroup = document.getElementById('email-group');
    const usernameGroup = document.getElementById('username-group');
    const passwordGroup = document.getElementById('password-group');
    const rememberGroup = document.getElementById('remember-group');
    const credsStep = document.getElementById('credentials-step');
    const twoFaStep = document.getElementById('2fa-step');

    const urlParams = new URLSearchParams(window.location.search);
    const resetToken = urlParams.get('reset_token');
    const isRegister = urlParams.get('register') === 'true';
    const rawRedirect = urlParams.get('redirect');
    const safeRedirect = (
        typeof rawRedirect === 'string' &&
        rawRedirect.startsWith('/') &&
        !rawRedirect.startsWith('//') &&
        !rawRedirect.includes('\\') &&
        !rawRedirect.startsWith('/login') &&
        !rawRedirect.startsWith('/api/')
    ) ? rawRedirect : '/home';

    // Priorité au mode d'initialisation demandé par l'URL
    if (resetToken) {
        setMode('reset');
    } else if (isRegister) {
        setMode('register');
    } else {
        setMode('login');
    }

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

    function setMode(mode) {
        currentMode = mode;
        errorBox.style.display = 'none';
        successBox.style.display = 'none';
        form.reset();

        credsStep.classList.remove('hidden');
        twoFaStep.classList.add('hidden');
        emailGroup.style.display = 'none';
        usernameGroup.style.display = 'block';
        passwordGroup.style.display = 'block';
        rememberGroup.style.display = 'flex';
        if (forgotLink) forgotLink.style.display = 'none';
        document.querySelector('.toggle-mode-container').classList.remove('hidden');

        if (mode === 'login') {
            if (window.FOCAL_OBS_MODE || document.documentElement.classList.contains('obs-layout')) {
                const rememberInput = document.getElementById('remember');
                if (rememberInput) rememberInput.checked = true;
            }
            cardTitle.textContent = t.login_title;
            cardSubtitle.textContent = t.login_sub;
            formBtn.textContent = t.login_btn;
            toggleText.textContent = t.login_toggle;
            toggleLink.textContent = t.login_link;
            if (forgotLink) forgotLink.style.display = 'inline';

            if (urlParams.get('verified') === 'true') {
                successBox.textContent = lang === 'fr'
                    ? "Votre adresse email a été validée avec succès ! Vous pouvez maintenant entrer dans le HUB."
                    : "Your email address has been successfully verified! You can now enter the HUB.";
                successBox.style.display = 'block';
                window.history.replaceState({}, document.title, "/login");
            }
        }
        else if (mode === 'register') {
            cardTitle.textContent = t.reg_title;
            cardSubtitle.textContent = t.reg_sub;
            formBtn.textContent = t.reg_btn;
            toggleText.textContent = t.reg_toggle;
            toggleLink.textContent = t.reg_link;
            emailGroup.style.display = 'block';
        }
        else if (mode === '2fa') {
            credsStep.classList.add('hidden');
            twoFaStep.classList.remove('hidden');
            document.querySelector('.toggle-mode-container').classList.add('hidden');
            formBtn.textContent = lang === 'fr' ? "Valider le code" : "Validate Code";
            setTimeout(() => document.getElementById('totp-token').focus(), 100);
        }
        else if (mode === 'forgot') {
            cardTitle.textContent = t.forgot_title;
            cardSubtitle.textContent = t.forgot_sub;
            formBtn.textContent = t.forgot_btn;
            usernameGroup.style.display = 'none';
            passwordGroup.style.display = 'none';
            rememberGroup.style.display = 'none';
            emailGroup.style.display = 'block';
            toggleText.textContent = t.forgot_toggle;
            toggleLink.textContent = t.forgot_link;
        }
        else if (mode === 'reset') {
            cardTitle.textContent = t.reset_title;
            cardSubtitle.textContent = t.reset_sub;
            formBtn.textContent = t.reset_btn;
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
            website_url: document.getElementById('website_url') ? document.getElementById('website_url').value : ''
        };

        try {
            let res, data;

            if (currentMode === 'login') {
                res = await fetch('/api/auth/login', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });
                data = await res.json();

                if (res.ok && data.success) {
                    // ⚡ CORRECTION CRITIQUE : Si le compte requiert l'A2F, on bloque la redirection !
                    if (data.requires2FA) {
                        setMode('2fa');
                        return; // On stoppe l'exécution ici pour laisser l'utilisateur saisir le code
                    }
                    // Redirection vers le dock OBS d'origine ou le HUB
                    window.location.href = safeRedirect;
                } else {
                    throw new Error(data.error);
                }
            }
            else if (currentMode === '2fa') {
                const token = document.getElementById('totp-token').value;
                res = await fetch('/api/auth/login/2fa', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ token })
                });
                data = await res.json();

                if (res.ok && data.success) {
                    window.location.href = safeRedirect;
                } else {
                    document.getElementById('totp-token').value = '';
                    throw new Error(data.error);
                }
            }
            else if (currentMode === 'register') {
                res = await fetch('/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
                data = await res.json();
                if (res.ok && data.success) {
                    successBox.textContent = lang === 'fr' ? "Compte créé ! Bascule..." : "Account created! Switching...";
                    successBox.style.display = 'block';
                    setTimeout(() => setMode('login'), 2000);
                } else throw new Error(data.error);
            }
            else if (currentMode === 'forgot') {
                res = await fetch('/api/auth/forgot-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: payload.email }) });
                data = await res.json();
                if (res.ok) {
                    successBox.textContent = lang === 'fr' ? "Si cet email existe, un lien vous a été envoyé." : "If this email exists, a link has been sent.";
                    successBox.style.display = 'block';
                } else throw new Error(data.error);
            }
            else if (currentMode === 'reset') {
                res = await fetch('/api/auth/reset-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: resetToken, password: payload.password }) });
                data = await res.json();
                if (res.ok) {
                    successBox.textContent = lang === 'fr' ? "Mot de passe modifié !" : "Password updated!";
                    successBox.style.display = 'block';
                    window.history.replaceState({}, document.title, "/login");
                    setTimeout(() => setMode('login'), 2000);
                } else throw new Error(data.error);
            }
        } catch (err) {
            errorBox.textContent = err.message || "Error.";
            errorBox.style.display = 'block';
        } finally {
            formBtn.disabled = false;
        }
    });
});
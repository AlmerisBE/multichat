document.addEventListener('DOMContentLoaded', async () => {
    await appCore.isReady;

    let calendar;
    let timePicker;
    const modal = document.getElementById('event-modal');
    const form = document.getElementById('schedule-form');
    const deleteBtn = document.getElementById('btn-delete');
    const modalTitle = document.getElementById('modal-title');
    const gameInput = document.getElementById('sch-game');

    // 1. Initialisation du Calendrier
    const calendarEl = document.getElementById('calendar');
    calendar = new FullCalendar.Calendar(calendarEl, {
        height: 'auto',
        initialView: 'timeGridWeek',

        // Sécurisation : on extrait juste "fr" ou "en" au cas où le format serait "fr-FR"
        locale: (appCore.i18n.locale || 'fr').substring(0, 2),

        // Traduction forcée et personnalisée des boutons
        buttonText: {
            today: "Aujourd'hui",
            month: 'Mois',
            week: 'Semaine',
            day: 'Jour'
        },

        firstDay: 1,
        headerToolbar: {
            left: 'prev,next today',
            center: 'title',
            right: 'dayGridMonth,timeGridWeek,timeGridDay'
        },
        slotMinTime: '06:00:00',
        allDaySlot: false,
        editable: false,
        selectable: true,

        // ⚡ FETCH DYNAMIQUE DE L'API
        events: async function (info, successCallback, failureCallback) {
            try {
                const res = await fetch('/api/schedule');
                const data = await res.json();

                // On crée un dictionnaire qui stockera les dernières infos de chaque jeu
                window.gameHistory = {};

                data.forEach(item => {
                    const game = item.game_name ? item.game_name.trim() : null;
                    if (!game) return;

                    // Si le jeu n'est pas encore dans l'historique, ou si cette diffusion est plus récente
                    if (!window.gameHistory[game] || new Date(item.start_time) > new Date(window.gameHistory[game].date)) {
                        window.gameHistory[game] = {
                            date: item.start_time,
                            duration: item.duration_minutes,
                            difficulty: item.difficulty,
                            episode: item.episode
                        };
                    }
                });

                // On remplit le combobox (datalist) avec les jeux uniques
                const dataList = document.getElementById('game-history-list');
                dataList.innerHTML = ''; // On vide au cas où
                Object.keys(window.gameHistory).forEach(game => {
                    const option = document.createElement('option');
                    option.value = game;
                    dataList.appendChild(option);
                });

                // Transformation des données BDD en événements FullCalendar
                const events = data.map(item => {
                    const startDate = new Date(item.start_time);
                    const endDate = new Date(startDate.getTime() + item.duration_minutes * 60000);

                    return {
                        id: item.id,
                        // ⚡ Si un titre existe, on l'affiche avec le jeu entre parenthèses
                        title: item.title ? `${item.title} (${item.game_name})` : item.game_name,
                        start: startDate,
                        end: endDate,
                        extendedProps: {
                            duration: item.duration_minutes,
                            platforms: item.platforms,
                            gameName: item.game_name,
                            rawTitle: item.title,
                            description: item.description,
                            episode: item.episode,
                            difficulty: item.difficulty,
                            objective: item.objective,
                            linked_session_id: item.linked_session_id
                        }
                    };
                });
                successCallback(events);
            } catch (error) {
                failureCallback(error);
            }
        },

        // Clic sur une case vide : Créer un événement
        dateClick: function (info) {
            openModal({
                start: info.dateStr,
                duration: 120,
                game: '',
                title: '',
                description: '',
                platforms: []
            });
        },

        eventClick: function (info) {
            const ev = info.event;
            const localISOTime = new Date(ev.start.getTime() - (ev.start.getTimezoneOffset() * 60000)).toISOString().slice(0, 16);

            openModal({
                id: ev.id,
                start: localISOTime,
                duration: ev.extendedProps.duration,
                game: ev.extendedProps.gameName,
                title: ev.extendedProps.rawTitle,
                description: ev.extendedProps.description,
                platforms: ev.extendedProps.platforms,
                episode: ev.extendedProps.episode,
                difficulty: ev.extendedProps.difficulty,
                objective: ev.extendedProps.objective,
                linked_session_id: ev.extendedProps.linked_session_id
            });
        }
    });

    calendar.render();

    // Initialisation de Flatpickr pour forcer l'affichage en 24h et en Français
    timePicker = flatpickr("#sch-time", {
        enableTime: true,
        time_24hr: true,
        dateFormat: "Y-m-d\\TH:i", // Format technique ISO lu par la base de données
        altInput: true,
        altInputClass: "login-input", // Conserve le design de l'application
        altFormat: "d/m/Y à H:i", // Format visuel affiché à l'utilisateur (ex: 17/06/2026 à 20:00)
        locale: (appCore.i18n.locale || 'fr').substring(0, 2) === 'fr' ? 'fr' : 'en'
    });

    // 2. Gestion de la Fenêtre Modale
    window.openModal = (data = {}) => {
        document.getElementById('sch-id').value = data.id || '';
        if (data.start) timePicker.setDate(data.start.substring(0, 16)); else timePicker.clear();
        document.getElementById('sch-duration').value = data.duration || 120;
        document.getElementById('sch-game').value = data.game || '';
        document.getElementById('sch-title').value = data.title || '';
        document.getElementById('sch-desc').value = data.description || '';
        document.getElementById('sch-episode').value = data.episode || '';
        document.getElementById('sch-diff').value = data.difficulty || '';
        document.getElementById('sch-obj').value = data.objective || '';

        const plats = data.platforms || [];
        document.getElementById('sch-plat-twitch').checked = plats.includes('twitch');
        document.getElementById('sch-plat-youtube').checked = plats.includes('youtube');

        // ⚡ NOUVEAU : Gestion du bouton Statistiques
        const btnStats = document.getElementById('btn-view-stats');
        if (data.linked_session_id) {
            btnStats.style.display = 'block';
            btnStats.href = `/analytics-sessions?session=${data.linked_session_id}`;
        } else {
            btnStats.style.display = 'none';
        }

        modalTitle.innerText = data.id ? 'Modifier la diffusion' : 'Programmer un live';
        deleteBtn.style.display = data.id ? 'block' : 'none';
        modal.style.display = 'flex';
    };

    window.closeModal = () => {
        modal.style.display = 'none';
        form.reset();
    };

    // 3. Soumission du Formulaire (Création ou Mise à jour)
    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        const id = document.getElementById('sch-id').value;
        const localTime = new Date(document.getElementById('sch-time').value).toISOString();
        const payload = {
            start_time: localTime,
            duration_minutes: document.getElementById('sch-duration').value,
            game_name: document.getElementById('sch-game').value,
            episode: document.getElementById('sch-episode').value,
            difficulty: document.getElementById('sch-diff').value,
            objective: document.getElementById('sch-obj').value,
            title: document.getElementById('sch-title').value,
            description: document.getElementById('sch-desc').value,
            platforms: []
        };

        if (document.getElementById('sch-plat-twitch').checked) payload.platforms.push('twitch');
        if (document.getElementById('sch-plat-youtube').checked) payload.platforms.push('youtube');

        try {
            const method = id ? 'PUT' : 'POST';
            const url = id ? `/api/schedule/${id}` : '/api/schedule';

            const res = await fetch(url, {
                method: method,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (res.ok) {
                appCore.showToast('Planning mis à jour');
                closeModal();
                calendar.refetchEvents(); // Recharge visuellement le calendrier
            } else throw new Error("Erreur de sauvegarde");
        } catch (e) { appCore.showToast(e.message, true); }
    });

    // 4. Suppression
    window.deleteEvent = async () => {
        const id = document.getElementById('sch-id').value;
        if (!id || !confirm("Voulez-vous vraiment supprimer cette diffusion ?")) return;

        await fetch(`/api/schedule/${id}`, { method: 'DELETE' });
        appCore.showToast('Diffusion supprimée');
        closeModal();
        calendar.refetchEvents();
    };

    // 5. Génération IA
    const generateAiBtn = document.getElementById('btn-generate-ai');
    generateAiBtn.addEventListener('click', async () => {
        const game = document.getElementById('sch-game').value.trim();
        const duration = document.getElementById('sch-duration').value || 120;
        const episode = document.getElementById('sch-episode').value.trim();
        const difficulty = document.getElementById('sch-diff').value.trim();
        const objective = document.getElementById('sch-obj').value.trim();

        if (!game) return appCore.showToast("Veuillez d'abord saisir un jeu ou une catégorie.", true);

        const originalText = generateAiBtn.innerHTML;
        generateAiBtn.innerHTML = "⏳ Génération...";
        generateAiBtn.disabled = true;
        generateAiBtn.style.opacity = "0.7";

        try {
            const res = await fetch('/api/schedule/generate-ai', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    game_name: game,
                    duration_minutes: duration,
                    episode: episode,
                    difficulty: difficulty,
                    objective: objective
                })
            });

            const data = await res.json();
            if (!res.ok || data.error) {
                // Si le backend renvoie un code de traduction (errorCode), on le traduit
                if (data.errorCode) {
                    const localizedMessage = appCore.i18n.t(data.errorCode);
                    appCore.showToast(localizedMessage);
                } else {
                    // Sécurité de secours : affiche le message brut s'il n'y a pas de code
                    appCore.showToast(data.error || "Erreur inconnue");
                }
                return;
            }

            // Animation visuelle sympa et remplissage
            document.getElementById('sch-title').value = data.title;
            document.getElementById('sch-desc').value = data.description;

            // Déclenche l'événement 'input' si vous écoutez les changements sur ces champs plus tard
            document.getElementById('sch-title').dispatchEvent(new Event('input'));

            appCore.showToast("Titre et description générés par l'IA !");
        } catch (e) {
            appCore.showToast(e.message, true);
        } finally {
            generateAiBtn.innerHTML = originalText;
            generateAiBtn.disabled = false;
            generateAiBtn.style.opacity = "1";
        }
    });

    gameInput.addEventListener('input', (e) => {
        // Sécurité : On s'assure qu'on est en mode "Création" et non en "Édition"
        // (Ajustez 'currentEditId' selon la variable que vous utilisez pour savoir si un ID est en cours d'édition)
        if (document.getElementById('sch-id').value) return;

        const selectedGame = e.target.value.trim();
        const history = window.gameHistory ? window.gameHistory[selectedGame] : null;

        if (history) {
            // 1. Préremplissage de la durée et de la difficulté
            document.getElementById('sch-duration').value = history.duration || '';
            document.getElementById('sch-diff').value = history.difficulty || '';

            // 2. Calcul intelligent de l'épisode suivant
            let nextEpisode = '';
            const lastEpString = history.episode || '';

            // Cherche un nombre dans la chaîne (ex: "37", "Ep 37", "S01E05") et l'incrémente
            const numMatch = lastEpString.match(/\d+/);
            if (numMatch) {
                nextEpisode = lastEpString.replace(/\d+/, (n) => parseInt(n) + 1);
            } else if (lastEpString !== '') {
                // Si ce n'est pas un nombre (ex: "Pilot"), on remet juste la même chaîne
                nextEpisode = lastEpString;
            }

            document.getElementById('sch-episode').value = nextEpisode;
        }
    });
});
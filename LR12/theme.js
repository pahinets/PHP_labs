// Перемикач світлої та темної теми для трекера прочитаних книг.
// Вибір зберігається в localStorage; за відсутності запису береться системна тема.
(function () {
    'use strict';

    const STORAGE_KEY = 'practicum12_theme';
    const root = document.documentElement;
    let saved = null;

    try {
        saved = localStorage.getItem(STORAGE_KEY);
    } catch (error) {
        saved = null;
    }

    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const initialTheme = saved === 'dark' || saved === 'light' ? saved : (prefersDark ? 'dark' : 'light');
    root.setAttribute('data-theme', initialTheme);

    document.addEventListener('DOMContentLoaded', () => {
        const button = document.getElementById('theme-toggle');
        if (!button) {
            return;
        }

        function updateButtonLabel() {
            const isDark = root.getAttribute('data-theme') === 'dark';
            button.textContent = isDark ? 'Світла тема' : 'Темна тема';
        }

        button.addEventListener('click', () => {
            const nextTheme = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
            root.setAttribute('data-theme', nextTheme);
            try {
                localStorage.setItem(STORAGE_KEY, nextTheme);
            } catch (error) {
                // Ігноруємо обмеження приватного режиму браузера
            }
            updateButtonLabel();
        });

        updateButtonLabel();
    });
})();

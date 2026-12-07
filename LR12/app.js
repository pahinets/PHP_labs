// Практична робота №12 · Варіант 9 — Трекер прочитаних книг
// Керування масивом книг у localStorage, оновлення прогресу «сторінка X із Y»
// та прив'язка CSS-анімацій (transition + @keyframes + animation-play-state).
(function () {
    'use strict';

    const BOOKS_STORAGE_KEY = 'practicum12_books_v1';
    const PAUSE_STORAGE_KEY = 'practicum12_animations_paused';
    const MIN_PAGES = 1;
    const MAX_PAGES = 5000;

    // Початковий демонстраційний набір книг із різними станами прогресу
    const DEFAULT_BOOKS = [
        {
            id: 'book-1',
            title: 'Кобзар',
            author: 'Тарас Шевченко',
            totalPages: 420,
            currentPage: 420,
            updatedAt: 1765000100000
        },
        {
            id: 'book-2',
            title: '1984',
            author: 'Джордж Орвелл',
            totalPages: 328,
            currentPage: 246,
            updatedAt: 1765000400000
        },
        {
            id: 'book-3',
            title: 'Чистий код',
            author: 'Роберт Мартін',
            totalPages: 464,
            currentPage: 162,
            updatedAt: 1765000300000
        },
        {
            id: 'book-4',
            title: 'Тигролови',
            author: 'Іван Багряний',
            totalPages: 304,
            currentPage: 48,
            updatedAt: 1765000200000
        },
        {
            id: 'book-5',
            title: 'Дюна',
            author: 'Френк Герберт',
            totalPages: 688,
            currentPage: 0,
            updatedAt: 1765000000000
        }
    ];

    // Поточний стан застосунку
    const state = {
        books: [],
        search: '',
        statusFilter: 'all',
        sortBy: 'updated',
        animationsPaused: false
    };

    // Посилання на DOM-елементи
    const elements = {
        animationToggle: document.getElementById('animation-toggle'),
        animationStatus: document.getElementById('animation-status'),
        statTotalBooks: document.getElementById('stat-total-books'),
        statReadingBooks: document.getElementById('stat-reading-books'),
        statCompletedBooks: document.getElementById('stat-completed-books'),
        statTotalPages: document.getElementById('stat-total-pages'),
        overallProgressBar: document.getElementById('overall-progress-bar'),
        overallProgressText: document.getElementById('overall-progress-text'),
        filterForm: document.getElementById('filter-form'),
        searchInput: document.getElementById('search-input'),
        sortSelect: document.getElementById('sort-select'),
        resetDemoBtn: document.getElementById('reset-demo-btn'),
        liveFeedback: document.getElementById('live-feedback'),
        visibleCount: document.getElementById('visible-count'),
        booksList: document.getElementById('books-list'),
        emptyState: document.getElementById('empty-state'),
        addBookForm: document.getElementById('add-book-form'),
        titleInput: document.getElementById('book-title'),
        authorInput: document.getElementById('book-author'),
        totalPagesInput: document.getElementById('book-total-pages'),
        currentPageInput: document.getElementById('book-current-page')
    };

    const touchedFields = new Set();

    // ---------- Чисті допоміжні функції обчислення прогресу ----------

    function clampPage(page, totalPages) {
        const numeric = Math.round(Number(page));
        if (!Number.isFinite(numeric) || numeric < 0) {
            return 0;
        }
        return Math.min(numeric, totalPages);
    }

    function getProgressPercent(currentPage, totalPages) {
        if (!totalPages || totalPages <= 0) {
            return 0;
        }
        return Math.round((currentPage / totalPages) * 100);
    }

    function getBookStatus(book) {
        if (book.currentPage >= book.totalPages) {
            return 'completed';
        }
        if (book.currentPage > 0) {
            return 'reading';
        }
        return 'planned';
    }

    function getProgressVisualState(book) {
        const status = getBookStatus(book);
        if (status === 'completed' || status === 'planned') {
            return status;
        }
        const percent = getProgressPercent(book.currentPage, book.totalPages);
        return percent >= 75 ? 'near' : 'reading';
    }

    function getStatusBadgeMeta(status) {
        if (status === 'completed') {
            return { text: '✓ Прочитано', className: 'status-badge--completed', pulse: false };
        }
        if (status === 'reading') {
            return { text: '● Читаю', className: 'status-badge--reading', pulse: true };
        }
        return { text: '○ Не почато', className: 'status-badge--planned', pulse: false };
    }

    function formatProgressText(currentPage, totalPages) {
        const percent = getProgressPercent(currentPage, totalPages);
        return `Сторінка ${currentPage} із ${totalPages} (${percent}%)`;
    }

    // ---------- Робота з localStorage ----------

    function sanitizeBook(raw, fallbackIndex) {
        if (!raw || typeof raw !== 'object') {
            return null;
        }
        const title = typeof raw.title === 'string' ? raw.title.trim() : '';
        const author = typeof raw.author === 'string' ? raw.author.trim() : '';
        const totalPages = Math.round(Number(raw.totalPages));
        if (title.length < 2 || author.length < 2 || !Number.isFinite(totalPages) || totalPages < MIN_PAGES || totalPages > MAX_PAGES) {
            return null;
        }
        const currentPage = clampPage(raw.currentPage, totalPages);
        const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `book-${Date.now()}-${fallbackIndex}`;
        const updatedAt = Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : Date.now();
        return { id, title, author, totalPages, currentPage, updatedAt };
    }

    function cloneDefaults() {
        return DEFAULT_BOOKS.map((book) => ({ ...book }));
    }

    function loadBooks() {
        try {
            const raw = localStorage.getItem(BOOKS_STORAGE_KEY);
            if (!raw) {
                const defaults = cloneDefaults();
                saveBooks(defaults);
                return defaults;
            }
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) {
                return cloneDefaults();
            }
            const sanitized = parsed
                .map((item, idx) => sanitizeBook(item, idx))
                .filter(Boolean);
            return sanitized;
        } catch (error) {
            return cloneDefaults();
        }
    }

    function saveBooks(books) {
        try {
            localStorage.setItem(BOOKS_STORAGE_KEY, JSON.stringify(books));
        } catch (error) {
            showFeedback('Не вдалося зберегти дані у localStorage.', true);
        }
    }

    function loadAnimationPause() {
        try {
            return localStorage.getItem(PAUSE_STORAGE_KEY) === 'true';
        } catch (error) {
            return false;
        }
    }

    function saveAnimationPause(paused) {
        try {
            localStorage.setItem(PAUSE_STORAGE_KEY, String(paused));
        } catch (error) {
            // Ігноруємо обмеження сховища
        }
    }

    // ---------- Керування анімаціями (animation-play-state та visibilitychange) ----------

    function syncAnimationControls() {
        const root = document.documentElement;
        root.classList.toggle('animations-paused', state.animationsPaused);

        // Кнопка змінює текст («Пауза анімацій» / «Відновити анімації»),
        // тому aria-pressed не використовується (згідно з WCAG 2.2.2)
        elements.animationToggle.textContent = state.animationsPaused
            ? 'Відновити анімації'
            : 'Пауза анімацій';

        const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (state.animationsPaused) {
            elements.animationStatus.textContent = 'Анімації на паузі';
        } else if (prefersReduced) {
            elements.animationStatus.textContent = 'Режим зменшеного руху (система)';
        } else {
            elements.animationStatus.textContent = 'Анімації активні';
        }
    }

    function handleVisibilityChange() {
        document.documentElement.classList.toggle('tab-hidden', document.hidden);
    }

    function triggerOneShotClass(element, className) {
        element.classList.remove(className);
        // Перезапуск анімації при повторному виклику
        void element.offsetWidth;
        element.classList.add(className);

        // Захист для prefers-reduced-motion: якщо анімація не запустилася,
        // animationend не спрацює, тому клас знімаємо відразу
        const running = typeof element.getAnimations === 'function' ? element.getAnimations() : [];
        if (running.length === 0) {
            element.classList.remove(className);
            return;
        }

        const onEnd = () => {
            element.classList.remove(className);
        };
        element.addEventListener('animationend', onEnd, { once: true });
        element.addEventListener('animationcancel', onEnd, { once: true });
    }

    // ---------- Сповіщення та агрегований стан бібліотеки ----------

    function showFeedback(message, isError = false) {
        elements.liveFeedback.textContent = message;
        elements.liveFeedback.classList.toggle('flash--error', isError);
        elements.liveFeedback.hidden = false;
    }

    function updateOverviewUI() {
        const totalBooks = state.books.length;
        let readingBooks = 0;
        let completedBooks = 0;
        let readPages = 0;
        let allPages = 0;

        for (const book of state.books) {
            const status = getBookStatus(book);
            if (status === 'reading') {
                readingBooks += 1;
            } else if (status === 'completed') {
                completedBooks += 1;
            }
            readPages += book.currentPage;
            allPages += book.totalPages;
        }

        elements.statTotalBooks.textContent = String(totalBooks);
        elements.statReadingBooks.textContent = String(readingBooks);
        elements.statCompletedBooks.textContent = String(completedBooks);
        elements.statTotalPages.textContent = `${readPages} / ${allPages}`;

        // Оновлюємо нативний <progress> без перестворення елемента, щоб спрацював CSS transition
        const safeMax = allPages > 0 ? allPages : 1;
        elements.overallProgressBar.max = safeMax;
        elements.overallProgressBar.value = allPages > 0 ? readPages : 0;

        let overallState = 'planned';
        if (allPages > 0 && readPages >= allPages) {
            overallState = 'completed';
        } else if (readPages > 0) {
            overallState = getProgressPercent(readPages, allPages) >= 75 ? 'near' : 'reading';
        }
        elements.overallProgressBar.dataset.state = overallState;
        elements.overallProgressText.textContent = formatProgressText(readPages, allPages);
    }

    // ---------- Фільтрація, сортування та рендер списку книг ----------

    function getFilteredBooks() {
        const query = state.search.trim().toLowerCase();
        const filtered = state.books.filter((book) => {
            const matchesStatus = state.statusFilter === 'all' || getBookStatus(book) === state.statusFilter;
            const matchesQuery = !query
                || book.title.toLowerCase().includes(query)
                || book.author.toLowerCase().includes(query);
            return matchesStatus && matchesQuery;
        });

        filtered.sort((a, b) => {
            if (state.sortBy === 'progress-desc') {
                return getProgressPercent(b.currentPage, b.totalPages) - getProgressPercent(a.currentPage, a.totalPages);
            }
            if (state.sortBy === 'progress-asc') {
                return getProgressPercent(a.currentPage, a.totalPages) - getProgressPercent(b.currentPage, b.totalPages);
            }
            if (state.sortBy === 'title') {
                return a.title.localeCompare(b.title, 'uk');
            }
            return b.updatedAt - a.updatedAt;
        });

        return filtered;
    }

    function applyCardState(card, book) {
        const status = getBookStatus(book);
        const visualState = getProgressVisualState(book);
        const badgeMeta = getStatusBadgeMeta(status);

        card.classList.toggle('book-card--completed', status === 'completed');

        const badge = card.querySelector('.status-badge');
        badge.className = `status-badge ${badgeMeta.className}${badgeMeta.pulse ? ' status-badge--pulse' : ''}`;
        badge.textContent = badgeMeta.text;

        const progressText = card.querySelector('.progress-meta__text');
        progressText.textContent = formatProgressText(book.currentPage, book.totalPages);

        // Оновлення value на існуючому <progress> запускає плавний CSS transition
        const progressEl = card.querySelector('progress.reading-progress');
        progressEl.max = book.totalPages;
        progressEl.value = book.currentPage;
        progressEl.dataset.state = visualState;

        const pageInput = card.querySelector('.js-page-input');
        pageInput.max = String(book.totalPages);
        pageInput.value = String(book.currentPage);

        const decBtn = card.querySelector('[data-action="dec-10"]');
        const inc10Btn = card.querySelector('[data-action="inc-10"]');
        const inc25Btn = card.querySelector('[data-action="inc-25"]');
        const completeBtn = card.querySelector('[data-action="complete"]');
        const resetBtn = card.querySelector('[data-action="reset"]');

        decBtn.disabled = book.currentPage <= 0;
        resetBtn.disabled = book.currentPage <= 0;
        inc10Btn.disabled = book.currentPage >= book.totalPages;
        inc25Btn.disabled = book.currentPage >= book.totalPages;
        completeBtn.disabled = book.currentPage >= book.totalPages;
    }

    function createBookCard(book, animateEntry) {
        const card = document.createElement('article');
        card.className = 'book-card';
        card.dataset.bookId = book.id;

        // Верхня частина картки: назва, автор, бейдж стану
        const header = document.createElement('div');
        header.className = 'book-card__header';

        const titleWrap = document.createElement('div');
        const titleEl = document.createElement('h3');
        titleEl.className = 'book-card__title';
        titleEl.textContent = book.title;

        const authorEl = document.createElement('p');
        authorEl.className = 'book-card__author';
        authorEl.textContent = book.author;

        titleWrap.append(titleEl, authorEl);

        const badge = document.createElement('span');
        badge.className = 'status-badge';
        header.append(titleWrap, badge);

        // Блок анімованого прогрес-бару «Сторінка X із Y»
        const progressBlock = document.createElement('div');
        progressBlock.className = 'book-card__progress';

        const progressMeta = document.createElement('div');
        progressMeta.className = 'progress-meta';

        const progressId = `progress-${book.id}`;
        const progressLabel = document.createElement('label');
        progressLabel.className = 'progress-meta__label';
        progressLabel.htmlFor = progressId;
        progressLabel.textContent = 'Прогрес читання';

        const progressText = document.createElement('span');
        progressText.className = 'progress-meta__text';

        progressMeta.append(progressLabel, progressText);

        const progressEl = document.createElement('progress');
        progressEl.id = progressId;
        progressEl.className = 'reading-progress';
        progressEl.max = book.totalPages;
        progressEl.value = book.currentPage;

        progressBlock.append(progressMeta, progressEl);

        // Панель керування прогресом
        const controls = document.createElement('div');
        controls.className = 'book-card__controls';

        const quickActions = document.createElement('div');
        quickActions.className = 'quick-actions';

        const buttons = [
            { action: 'dec-10', label: '−10 стор.', cls: 'btn btn-outline btn-sm' },
            { action: 'inc-10', label: '+10 стор.', cls: 'btn btn-sm' },
            { action: 'inc-25', label: '+25 стор.', cls: 'btn btn-sm' },
            { action: 'complete', label: 'Дочитати', cls: 'btn btn-outline btn-sm' },
            { action: 'reset', label: 'На початок', cls: 'btn btn-outline btn-sm' }
        ];

        for (const cfg of buttons) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = cfg.cls;
            btn.dataset.action = cfg.action;
            btn.textContent = cfg.label;
            quickActions.appendChild(btn);
        }

        // Форма точного переходу на сторінку X
        const jumpForm = document.createElement('form');
        jumpForm.className = 'page-jump-form';

        const inputId = `page-input-${book.id}`;
        const jumpLabel = document.createElement('label');
        jumpLabel.htmlFor = inputId;
        jumpLabel.textContent = 'Сторінка:';

        const pageInput = document.createElement('input');
        pageInput.type = 'number';
        pageInput.id = inputId;
        pageInput.name = 'page';
        pageInput.className = 'js-page-input';
        pageInput.inputMode = 'numeric';
        pageInput.min = '0';
        pageInput.max = String(book.totalPages);
        pageInput.step = '1';
        pageInput.value = String(book.currentPage);
        pageInput.enterKeyHint = 'done';

        const applyBtn = document.createElement('button');
        applyBtn.type = 'submit';
        applyBtn.className = 'btn btn-outline btn-sm';
        applyBtn.textContent = 'Оновити';

        const deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'btn btn-danger btn-sm';
        deleteBtn.dataset.action = 'delete';
        deleteBtn.textContent = 'Видалити';

        jumpForm.append(jumpLabel, pageInput, applyBtn, deleteBtn);
        controls.append(quickActions, jumpForm);
        card.append(header, progressBlock, controls);

        applyCardState(card, book);

        if (animateEntry) {
            triggerOneShotClass(card, 'book-card--entering');
        }

        return card;
    }

    function renderBooks(newlyAddedId = null) {
        const visibleBooks = getFilteredBooks();
        elements.booksList.replaceChildren();

        for (const book of visibleBooks) {
            const shouldAnimate = newlyAddedId === null || book.id === newlyAddedId;
            elements.booksList.appendChild(createBookCard(book, shouldAnimate));
        }

        elements.emptyState.hidden = visibleBooks.length > 0;
        elements.visibleCount.textContent = `Показано ${visibleBooks.length} із ${state.books.length}`;
        updateOverviewUI();
    }

    // ---------- Оновлення стану книги без перестворення DOM (плавний transition) ----------

    function updateBookProgress(bookId, nextPage) {
        const book = state.books.find((item) => item.id === bookId);
        if (!book) {
            return;
        }

        const prevPage = book.currentPage;
        const prevStatus = getBookStatus(book);
        const clamped = clampPage(nextPage, book.totalPages);

        if (clamped === prevPage) {
            return;
        }

        book.currentPage = clamped;
        book.updatedAt = Date.now();
        saveBooks(state.books);

        // Оновлюємо конкретну картку на місці, щоб CSS transition ширини <progress> відпрацював плавно
        const card = elements.booksList.querySelector(`[data-book-id="${CSS.escape(book.id)}"]`);
        if (card) {
            applyCardState(card, book);
            if (prevStatus !== 'completed' && getBookStatus(book) === 'completed') {
                triggerOneShotClass(card, 'book-card--celebrate');
            }
        }

        updateOverviewUI();

        const percent = getProgressPercent(book.currentPage, book.totalPages);
        if (getBookStatus(book) === 'completed') {
            showFeedback(`Книгу «${book.title}» прочитано повністю (${book.totalPages} із ${book.totalPages} стор., 100%).`);
        } else {
            showFeedback(`Оновлено «${book.title}»: сторінка ${book.currentPage} із ${book.totalPages} (${percent}%).`);
        }
    }

    function deleteBook(bookId) {
        const book = state.books.find((item) => item.id === bookId);
        if (!book) {
            return;
        }
        state.books = state.books.filter((item) => item.id !== bookId);
        saveBooks(state.books);
        renderBooks('');
        showFeedback(`Книгу «${book.title}» видалено зі списку.`);
    }

    // ---------- Валідація форми додавання книги ----------

    function setFieldError(input, message) {
        const errorEl = document.getElementById(`error-${input.id.replace('book-', '')}`);
        if (errorEl) {
            errorEl.textContent = message;
        }
        if (message) {
            input.setAttribute('aria-invalid', 'true');
        } else {
            input.removeAttribute('aria-invalid');
        }
    }

    function validateField(input) {
        const value = input.value.trim();

        if (input === elements.titleInput) {
            if (value.length < 2 || value.length > 120) {
                setFieldError(input, 'Введіть назву книги довжиною від 2 до 120 символів.');
                return false;
            }
            setFieldError(input, '');
            return true;
        }

        if (input === elements.authorInput) {
            if (value.length < 2 || value.length > 80) {
                setFieldError(input, 'Введіть ім’я автора довжиною від 2 до 80 символів.');
                return false;
            }
            setFieldError(input, '');
            return true;
        }

        if (input === elements.totalPagesInput) {
            const total = Number(value);
            if (!value || !Number.isInteger(total) || total < MIN_PAGES || total > MAX_PAGES) {
                setFieldError(input, `Вкажіть цілу кількість сторінок від ${MIN_PAGES} до ${MAX_PAGES}.`);
                return false;
            }
            setFieldError(input, '');
            return true;
        }

        if (input === elements.currentPageInput) {
            const current = value === '' ? 0 : Number(value);
            const total = Number(elements.totalPagesInput.value.trim());
            if (!Number.isInteger(current) || current < 0) {
                setFieldError(input, 'Поточна сторінка має бути невід’ємним цілим числом.');
                return false;
            }
            if (Number.isInteger(total) && total >= MIN_PAGES && current > total) {
                setFieldError(input, `Поточна сторінка не може перевищувати ${total}.`);
                return false;
            }
            setFieldError(input, '');
            return true;
        }

        return true;
    }

    function handleAddBookSubmit(event) {
        event.preventDefault();

        const inputs = [
            elements.titleInput,
            elements.authorInput,
            elements.totalPagesInput,
            elements.currentPageInput
        ];

        let firstInvalid = null;
        for (const input of inputs) {
            touchedFields.add(input.id);
            const valid = validateField(input);
            if (!valid && !firstInvalid) {
                firstInvalid = input;
            }
        }

        if (firstInvalid) {
            firstInvalid.focus();
            showFeedback('Перевірте поля форми та виправте помилки.', true);
            return;
        }

        const totalPages = Number(elements.totalPagesInput.value.trim());
        const currentPageRaw = elements.currentPageInput.value.trim();
        const currentPage = currentPageRaw === '' ? 0 : Number(currentPageRaw);

        const newBook = {
            id: `book-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            title: elements.titleInput.value.trim(),
            author: elements.authorInput.value.trim(),
            totalPages,
            currentPage: clampPage(currentPage, totalPages),
            updatedAt: Date.now()
        };

        state.books.unshift(newBook);
        saveBooks(state.books);

        // Якщо активний фільтр приховує щойно додану книгу, скидаємо фільтр на «Усі»
        if (state.statusFilter !== 'all' && getBookStatus(newBook) !== state.statusFilter) {
            state.statusFilter = 'all';
            const allRadio = document.getElementById('filter-all');
            if (allRadio) {
                allRadio.checked = true;
            }
        }

        elements.addBookForm.reset();
        elements.currentPageInput.value = '0';
        touchedFields.clear();
        for (const input of inputs) {
            setFieldError(input, '');
        }

        renderBooks(newBook.id);
        showFeedback(`Додано книгу «${newBook.title}» (${formatProgressText(newBook.currentPage, newBook.totalPages)}).`);
    }

    // ---------- Обробники подій ----------

    function bindEvents() {
        elements.animationToggle.addEventListener('click', () => {
            state.animationsPaused = !state.animationsPaused;
            saveAnimationPause(state.animationsPaused);
            syncAnimationControls();
        });

        document.addEventListener('visibilitychange', handleVisibilityChange);

        elements.filterForm.addEventListener('submit', (event) => {
            event.preventDefault();
        });

        elements.searchInput.addEventListener('input', () => {
            state.search = elements.searchInput.value;
            renderBooks('');
        });

        elements.filterForm.addEventListener('change', (event) => {
            if (event.target.name === 'status') {
                state.statusFilter = event.target.value;
                renderBooks('');
            } else if (event.target === elements.sortSelect) {
                state.sortBy = elements.sortSelect.value;
                renderBooks('');
            }
        });

        elements.resetDemoBtn.addEventListener('click', () => {
            state.books = cloneDefaults();
            state.search = '';
            state.statusFilter = 'all';
            state.sortBy = 'updated';
            elements.searchInput.value = '';
            elements.sortSelect.value = 'updated';
            const allRadio = document.getElementById('filter-all');
            if (allRadio) {
                allRadio.checked = true;
            }
            saveBooks(state.books);
            renderBooks(null);
            showFeedback('Відновлено демонстраційний набір із 5 книг.');
        });

        // Делегування кліків кнопок на картках книг
        elements.booksList.addEventListener('click', (event) => {
            const button = event.target.closest('button[data-action]');
            if (!button) {
                return;
            }
            const card = button.closest('.book-card');
            if (!card) {
                return;
            }
            const bookId = card.dataset.bookId;
            const book = state.books.find((item) => item.id === bookId);
            if (!book) {
                return;
            }

            const action = button.dataset.action;
            if (action === 'dec-10') {
                updateBookProgress(bookId, book.currentPage - 10);
            } else if (action === 'inc-10') {
                updateBookProgress(bookId, book.currentPage + 10);
            } else if (action === 'inc-25') {
                updateBookProgress(bookId, book.currentPage + 25);
            } else if (action === 'complete') {
                updateBookProgress(bookId, book.totalPages);
            } else if (action === 'reset') {
                updateBookProgress(bookId, 0);
            } else if (action === 'delete') {
                deleteBook(bookId);
            }
        });

        // Обробка ручного введення сторінки X
        elements.booksList.addEventListener('submit', (event) => {
            const form = event.target.closest('.page-jump-form');
            if (!form) {
                return;
            }
            event.preventDefault();
            const card = form.closest('.book-card');
            const input = form.querySelector('.js-page-input');
            if (!card || !input) {
                return;
            }
            const book = state.books.find((item) => item.id === card.dataset.bookId);
            if (!book) {
                return;
            }
            const parsed = Number(input.value.trim());
            if (!Number.isInteger(parsed) || parsed < 0 || parsed > book.totalPages) {
                showFeedback(`Введіть цілу сторінку від 0 до ${book.totalPages} для книги «${book.title}».`, true);
                input.focus();
                return;
            }
            updateBookProgress(book.id, parsed);
        });

        // Валідація форми: перевірка на blur (після редагування) та очищення на input
        const formInputs = [
            elements.titleInput,
            elements.authorInput,
            elements.totalPagesInput,
            elements.currentPageInput
        ];

        for (const input of formInputs) {
            input.addEventListener('blur', () => {
                if (input.value.trim() !== '' || touchedFields.has(input.id)) {
                    touchedFields.add(input.id);
                    validateField(input);
                }
            });

            input.addEventListener('input', () => {
                if (touchedFields.has(input.id)) {
                    validateField(input);
                }
                if (input === elements.totalPagesInput && touchedFields.has(elements.currentPageInput.id)) {
                    validateField(elements.currentPageInput);
                }
            });
        }

        elements.addBookForm.addEventListener('submit', handleAddBookSubmit);
    }

    // ---------- Ініціалізація ----------

    function init() {
        state.books = loadBooks();
        state.animationsPaused = loadAnimationPause();
        syncAnimationControls();
        handleVisibilityChange();
        bindEvents();
        renderBooks(null);
    }

    init();
})();

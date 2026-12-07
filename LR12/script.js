// Практикум №12 · Форум (продовження ЛР1–8).
// Усі запити проходять через api.php (PDO, CSRF, роль модератора, кеш).
// Додано: Canvas-діаграму на requestAnimationFrame, CSS-прогрес-бар переглянутих тем
// у localStorage, анімацію нових/закріплених тем і паузу (cancelAnimationFrame + animation-play-state).
'use strict';

const VIEWED_STORAGE_KEY = 'forum_viewed_topics_v1';
const PAUSE_STORAGE_KEY = 'forum_animations_paused';
const NEW_BADGE_DURATION_MS = 12000;

const search = document.getElementById('search');
const clearSearchBtn = document.getElementById('clear-search');
const results = document.getElementById('results');
const listStatus = document.getElementById('list-status');
const summary = document.getElementById('summary');
const form = document.getElementById('add-form');
const formStatus = document.getElementById('form-status');
const submitBtn = document.getElementById('submit-btn');
const details = document.getElementById('topic-details');
const pinnedOnly = document.getElementById('pinned-only');
const profile = document.getElementById('profile');

const animationToggle = document.getElementById('animation-toggle');
const animationStatus = document.getElementById('animation-status');
const readProgressBar = document.getElementById('read-progress');
const readProgressText = document.getElementById('read-progress-text');
const resetViewedBtn = document.getElementById('reset-viewed');

const chartCanvas = document.getElementById('forum-chart');
const chartCtx = chartCanvas.getContext('2d');
const chartTooltip = document.getElementById('chart-tooltip');
const replayChartBtn = document.getElementById('replay-chart');
const chartModeInputs = document.querySelectorAll('input[name="chart-mode"]');

let listRequest = 0;
let detailRequest = 0;
let selectedId = null;
let currentTopics = [];
let recentlyCreatedId = null;
let recentlyPinnedId = null;
let animationsPaused = false;
let viewedTopicIds = new Set();

// ---------- Збереження стану в localStorage ----------

function loadViewedTopics() {
    try {
        const raw = localStorage.getItem(VIEWED_STORAGE_KEY);
        if (!raw) return new Set();
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return new Set();
        return new Set(parsed.filter(id => Number.isInteger(id) && id > 0));
    } catch (error) {
        return new Set();
    }
}

function saveViewedTopics() {
    try {
        localStorage.setItem(VIEWED_STORAGE_KEY, JSON.stringify([...viewedTopicIds]));
    } catch (error) {
        // Ігноруємо обмеження приватного режиму
    }
}

function loadPausedState() {
    try {
        return localStorage.getItem(PAUSE_STORAGE_KEY) === 'true';
    } catch (error) {
        return false;
    }
}

function savePausedState(paused) {
    try {
        localStorage.setItem(PAUSE_STORAGE_KEY, String(paused));
    } catch (error) {
        // Ігноруємо обмеження сховища
    }
}

function prefersReducedMotion() {
    return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

// ---------- CSS-прогрес-бар переглянутих тем ----------

function updateReadProgress() {
    const total = currentTopics.length;
    let viewed = 0;
    for (const topic of currentTopics) {
        if (viewedTopicIds.has(topic.id)) {
            viewed += 1;
        }
    }
    const percent = total > 0 ? Math.round((viewed / total) * 100) : 0;

    // Оновлюємо value на існуючому <progress>, щоб спрацював плавний CSS transition
    readProgressBar.max = total > 0 ? total : 1;
    readProgressBar.value = total > 0 ? viewed : 0;
    readProgressBar.dataset.state = total > 0 && viewed >= total ? 'completed' : 'reading';
    readProgressText.textContent = `Переглянуто ${viewed} із ${total} тем (${percent}%)`;
    resetViewedBtn.disabled = viewed === 0;
}

// ---------- Керування анімаціями (CSS animation-play-state + Canvas cancelAnimationFrame) ----------

function syncAnimationState() {
    document.documentElement.classList.toggle('animations-paused', animationsPaused);

    // Текст кнопки змінюється між «Пауза» і «Відновити», тому aria-pressed не задається (WCAG 2.2.2)
    animationToggle.textContent = animationsPaused ? 'Відновити анімації' : 'Пауза анімацій';

    if (animationsPaused) {
        animationStatus.textContent = 'Анімації на паузі';
        forumChart.pause();
    } else if (prefersReducedMotion()) {
        animationStatus.textContent = 'Зменшений рух (система)';
        forumChart.renderImmediate();
    } else {
        animationStatus.textContent = 'Анімації активні';
        forumChart.resume();
    }
}

function handleVisibilityChange() {
    document.documentElement.classList.toggle('tab-hidden', document.hidden);
    if (document.hidden) {
        forumChart.pause();
    } else if (!animationsPaused) {
        forumChart.resume();
    }
}

function triggerOneShotAnimation(el, className) {
    el.classList.remove(className);
    void el.offsetWidth;
    el.classList.add(className);

    const running = typeof el.getAnimations === 'function' ? el.getAnimations() : [];
    if (running.length === 0) {
        el.classList.remove(className);
        return;
    }
    const clear = () => el.classList.remove(className);
    el.addEventListener('animationend', clear, { once: true });
    el.addEventListener('animationcancel', clear, { once: true });
}

// ---------- Контролер Canvas-діаграми (requestAnimationFrame) ----------

const forumChart = (() => {
    const LOGICAL_W = 700;
    const LOGICAL_H = 230;
    const MAX_AUTHORS = 6;
    const ANIM_DURATION_MS = 520;

    let mode = 'bars';
    let authorItems = [];
    let pinnedCount = 0;
    let totalCount = 0;

    let progress = 1;
    let startTime = 0;
    let rafId = null;
    let hoveredIndex = -1;
    let hitZones = [];

    function readColors() {
        const styles = getComputedStyle(document.documentElement);
        return {
            bg: styles.getPropertyValue('--chart-bg').trim() || '#fafbfd',
            grid: styles.getPropertyValue('--chart-grid').trim() || '#dde3ec',
            bar: styles.getPropertyValue('--chart-bar').trim() || '#4a76a8',
            barHover: styles.getPropertyValue('--chart-bar-hover').trim() || '#2f5b8f',
            pinned: styles.getPropertyValue('--chart-pinned').trim() || '#c77800',
            pinnedHover: styles.getPropertyValue('--chart-pinned-hover').trim() || '#a66200',
            text: styles.getPropertyValue('--chart-text').trim() || '#222222',
            muted: styles.getPropertyValue('--chart-muted').trim() || '#555555'
        };
    }

    function setupCanvasResolution() {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetW = Math.round(LOGICAL_W * dpr);
        const targetH = Math.round(LOGICAL_H * dpr);
        if (chartCanvas.width !== targetW || chartCanvas.height !== targetH) {
            chartCanvas.width = targetW;
            chartCanvas.height = targetH;
        }
        chartCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function aggregateTopics(topics) {
        totalCount = topics.length;
        pinnedCount = 0;
        const map = new Map();

        for (const topic of topics) {
            if (topic.is_pinned) pinnedCount += 1;
            const key = topic.author;
            const entry = map.get(key) || { author: key, total: 0, pinned: 0 };
            entry.total += 1;
            if (topic.is_pinned) entry.pinned += 1;
            map.set(key, entry);
        }

        authorItems = [...map.values()]
            .sort((a, b) => b.total - a.total || a.author.localeCompare(b.author, 'uk'))
            .slice(0, MAX_AUTHORS);
    }

    function easeOutCubic(t) {
        return 1 - Math.pow(1 - t, 3);
    }

    function truncateLabel(text, maxChars) {
        return text.length > maxChars ? text.slice(0, maxChars - 1) + '…' : text;
    }

    function drawBarChart(colors, eased) {
        hitZones = [];
        const pad = { top: 28, right: 20, bottom: 44, left: 42 };
        const plotW = LOGICAL_W - pad.left - pad.right;
        const plotH = LOGICAL_H - pad.top - pad.bottom;

        // Горизонтальна сітка та підписи осі Y
        const maxVal = Math.max(1, ...authorItems.map(item => item.total));
        const gridSteps = Math.min(4, maxVal);
        chartCtx.font = '11px Verdana, Arial, sans-serif';
        chartCtx.textAlign = 'right';
        chartCtx.textBaseline = 'middle';

        for (let i = 0; i <= gridSteps; i += 1) {
            const val = Math.round((maxVal * i) / gridSteps);
            const y = pad.top + plotH - (plotH * i) / gridSteps;
            chartCtx.strokeStyle = colors.grid;
            chartCtx.lineWidth = 1;
            chartCtx.beginPath();
            chartCtx.moveTo(pad.left, y);
            chartCtx.lineTo(LOGICAL_W - pad.right, y);
            chartCtx.stroke();

            chartCtx.fillStyle = colors.muted;
            chartCtx.fillText(String(val), pad.left - 8, y);
        }

        // Легенда вгорі праворуч
        chartCtx.save();
        chartCtx.textAlign = 'left';
        chartCtx.textBaseline = 'middle';
        chartCtx.fillStyle = colors.bar;
        chartCtx.fillRect(LOGICAL_W - 220, 8, 10, 10);
        chartCtx.fillStyle = colors.muted;
        chartCtx.fillText('Звичайні', LOGICAL_W - 205, 13);
        chartCtx.fillStyle = colors.pinned;
        chartCtx.fillRect(LOGICAL_W - 125, 8, 10, 10);
        chartCtx.fillStyle = colors.muted;
        chartCtx.fillText('Закріплені', LOGICAL_W - 110, 13);
        chartCtx.restore();

        // Стовпчики авторів
        const slotW = plotW / authorItems.length;
        const barW = Math.min(64, Math.max(24, slotW * 0.56));

        authorItems.forEach((item, index) => {
            const x = pad.left + index * slotW + (slotW - barW) / 2;
            const totalH = (item.total / maxVal) * plotH * eased;
            const pinnedH = (item.pinned / maxVal) * plotH * eased;
            const regularH = Math.max(0, totalH - pinnedH);
            const baseY = pad.top + plotH;
            const isHover = index === hoveredIndex;

            // Збереження координат для hover/click взаємодії
            hitZones.push({
                type: 'bar',
                index,
                x,
                y: pad.top,
                w: barW,
                h: plotH,
                item
            });

            chartCtx.save();
            // Звичайні теми (нижня частина стовпчика)
            if (regularH > 0) {
                chartCtx.fillStyle = isHover ? colors.barHover : colors.bar;
                chartCtx.fillRect(x, baseY - regularH, barW, regularH);
            }
            // Закріплені теми (верхня частина стовпчика)
            if (pinnedH > 0) {
                chartCtx.fillStyle = isHover ? colors.pinnedHover : colors.pinned;
                chartCtx.fillRect(x, baseY - regularH - pinnedH, barW, pinnedH);
            }

            // Числове значення над стовпчиком
            chartCtx.fillStyle = colors.text;
            chartCtx.font = isHover ? 'bold 12px Verdana, Arial, sans-serif' : '11px Verdana, Arial, sans-serif';
            chartCtx.textAlign = 'center';
            chartCtx.textBaseline = 'bottom';
            chartCtx.fillText(String(item.total), x + barW / 2, baseY - totalH - 4);

            // Ім'я автора під віссю X
            chartCtx.fillStyle = isHover ? colors.text : colors.muted;
            chartCtx.font = isHover ? 'bold 11px Verdana, Arial, sans-serif' : '11px Verdana, Arial, sans-serif';
            chartCtx.textBaseline = 'top';
            chartCtx.fillText(truncateLabel(item.author, 13), x + barW / 2, baseY + 10);
            chartCtx.restore();
        });
    }

    function drawDonutChart(colors, eased) {
        hitZones = [];
        const cx = 225;
        const cy = LOGICAL_H / 2 + 4;
        const outerR = 78;
        const innerR = 44;
        const regularCount = totalCount - pinnedCount;
        const pinnedRatio = totalCount > 0 ? pinnedCount / totalCount : 0;
        const fullAngle = Math.PI * 2 * eased;
        const startAngle = -Math.PI / 2;
        const pinnedAngle = fullAngle * pinnedRatio;

        chartCtx.save();
        chartCtx.translate(cx, cy);

        // Фонове кільце
        chartCtx.beginPath();
        chartCtx.arc(0, 0, outerR, 0, Math.PI * 2);
        chartCtx.arc(0, 0, innerR, Math.PI * 2, 0, true);
        chartCtx.fillStyle = colors.grid;
        chartCtx.fill();

        // Сектор закріплених тем (ctx.arc)
        if (pinnedCount > 0 && pinnedAngle > 0) {
            chartCtx.beginPath();
            chartCtx.arc(0, 0, outerR, startAngle, startAngle + pinnedAngle);
            chartCtx.arc(0, 0, innerR, startAngle + pinnedAngle, startAngle, true);
            chartCtx.closePath();
            chartCtx.fillStyle = hoveredIndex === 0 ? colors.pinnedHover : colors.pinned;
            chartCtx.fill();
        }

        // Сектор звичайних тем (ctx.arc)
        if (regularCount > 0 && fullAngle > pinnedAngle) {
            chartCtx.beginPath();
            chartCtx.arc(0, 0, outerR, startAngle + pinnedAngle, startAngle + fullAngle);
            chartCtx.arc(0, 0, innerR, startAngle + fullAngle, startAngle + pinnedAngle, true);
            chartCtx.closePath();
            chartCtx.fillStyle = hoveredIndex === 1 ? colors.barHover : colors.bar;
            chartCtx.fill();
        }

        // Підпис у центрі кільця
        const pinnedPct = totalCount > 0 ? Math.round(pinnedRatio * 100) : 0;
        chartCtx.fillStyle = colors.text;
        chartCtx.font = 'bold 20px Verdana, Arial, sans-serif';
        chartCtx.textAlign = 'center';
        chartCtx.textBaseline = 'middle';
        chartCtx.fillText(`${pinnedPct}%`, 0, -6);
        chartCtx.fillStyle = colors.muted;
        chartCtx.font = '11px Verdana, Arial, sans-serif';
        chartCtx.fillText('закріплено', 0, 14);
        chartCtx.restore();

        // Легенда праворуч від діаграми
        const legendX = 365;
        const legendItems = [
            { label: `Закріплені теми: ${pinnedCount} (${pinnedPct}%)`, color: colors.pinned },
            { label: `Звичайні теми: ${regularCount} (${100 - pinnedPct}%)`, color: colors.bar },
            { label: `Усього в поточній вибірці: ${totalCount}`, color: colors.grid }
        ];

        chartCtx.save();
        chartCtx.textAlign = 'left';
        chartCtx.textBaseline = 'middle';
        legendItems.forEach((row, idx) => {
            const y = 78 + idx * 34;
            chartCtx.fillStyle = row.color;
            chartCtx.fillRect(legendX, y - 6, 12, 12);
            chartCtx.fillStyle = colors.text;
            chartCtx.font = idx === 2 ? 'bold 12px Verdana, Arial, sans-serif' : '12px Verdana, Arial, sans-serif';
            chartCtx.fillText(row.label, legendX + 20, y);
        });
        chartCtx.restore();

        hitZones.push({ type: 'donut', cx, cy, outerR, innerR, pinnedRatio });
    }

    function drawFrame() {
        setupCanvasResolution();
        const colors = readColors();

        // Обов'язкове очищення полотна перед кожним кадром (Крок 5)
        chartCtx.clearRect(0, 0, LOGICAL_W, LOGICAL_H);
        chartCtx.fillStyle = colors.bg;
        chartCtx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

        if (totalCount === 0) {
            chartCtx.fillStyle = colors.muted;
            chartCtx.font = '13px Verdana, Arial, sans-serif';
            chartCtx.textAlign = 'center';
            chartCtx.textBaseline = 'middle';
            chartCtx.fillText('Немає тем для побудови діаграми.', LOGICAL_W / 2, LOGICAL_H / 2);
            hitZones = [];
            return;
        }

        const eased = easeOutCubic(progress);
        if (mode === 'donut') {
            drawDonutChart(colors, eased);
        } else {
            drawBarChart(colors, eased);
        }
    }

    function stopLoop() {
        if (rafId !== null) {
            cancelAnimationFrame(rafId);
            rafId = null;
        }
    }

    function tick(timestamp) {
        if (animationsPaused || document.hidden) {
            stopLoop();
            return;
        }
        if (!startTime) startTime = timestamp;
        const elapsed = timestamp - startTime;
        progress = Math.min(1, elapsed / ANIM_DURATION_MS);
        drawFrame();

        if (progress < 1) {
            rafId = requestAnimationFrame(tick);
        } else {
            stopLoop();
        }
    }

    function startAnimation() {
        stopLoop();
        if (animationsPaused || document.hidden || prefersReducedMotion()) {
            progress = 1;
            drawFrame();
            return;
        }
        progress = 0;
        startTime = 0;
        rafId = requestAnimationFrame(tick);
    }

    function getCanvasPoint(event) {
        const rect = chartCanvas.getBoundingClientRect();
        return {
            x: ((event.clientX - rect.left) / rect.width) * LOGICAL_W,
            y: ((event.clientY - rect.top) / rect.height) * LOGICAL_H
        };
    }

    function handlePointerMove(event) {
        if (totalCount === 0) return;
        const pt = getCanvasPoint(event);
        let nextHover = -1;

        if (mode === 'bars') {
            for (const zone of hitZones) {
                if (pt.x >= zone.x && pt.x <= zone.x + zone.w && pt.y >= zone.y && pt.y <= zone.y + zone.h) {
                    nextHover = zone.index;
                    const share = Math.round((zone.item.total / totalCount) * 100);
                    chartTooltip.textContent = `Автор «${zone.item.author}»: тем — ${zone.item.total} `
                        + `(закріплених: ${zone.item.pinned}, частка: ${share}%). Клікніть для фільтрації.`;
                    break;
                }
            }
            chartCanvas.classList.toggle('is-interactive', nextHover !== -1);
            if (nextHover === -1) {
                chartTooltip.textContent = 'Наведіть курсор на стовпчик для деталей або натисніть на нього для фільтрації за автором.';
            }
        } else if (hitZones[0]) {
            const z = hitZones[0];
            const dx = pt.x - z.cx;
            const dy = pt.y - z.cy;
            const dist = Math.hypot(dx, dy);
            chartCanvas.classList.remove('is-interactive');
            if (dist >= z.innerR && dist <= z.outerR) {
                let angle = Math.atan2(dy, dx) + Math.PI / 2;
                if (angle < 0) angle += Math.PI * 2;
                const pinnedLimit = Math.PI * 2 * z.pinnedRatio;
                nextHover = angle <= pinnedLimit && pinnedCount > 0 ? 0 : 1;
                if (nextHover === 0) {
                    chartTooltip.textContent = `Закріплені теми: ${pinnedCount} із ${totalCount} (${Math.round(z.pinnedRatio * 100)}%).`;
                } else {
                    const reg = totalCount - pinnedCount;
                    chartTooltip.textContent = `Звичайні теми: ${reg} із ${totalCount} (${100 - Math.round(z.pinnedRatio * 100)}%).`;
                }
            } else {
                chartTooltip.textContent = 'Наведіть курсор на сектор кругової діаграми для перегляду статистики.';
            }
        }

        if (nextHover !== hoveredIndex) {
            hoveredIndex = nextHover;
            drawFrame();
        }
    }

    function handlePointerLeave() {
        chartCanvas.classList.remove('is-interactive');
        if (hoveredIndex !== -1) {
            hoveredIndex = -1;
            drawFrame();
        }
    }

    function handleClick(event) {
        if (mode !== 'bars' || totalCount === 0) return;
        const pt = getCanvasPoint(event);
        for (const zone of hitZones) {
            if (pt.x >= zone.x && pt.x <= zone.x + zone.w && pt.y >= zone.y && pt.y <= zone.y + zone.h) {
                pinnedOnly.checked = false;
                search.disabled = false;
                search.value = zone.item.author;
                clearSearchBtn.hidden = false;
                loadList();
                return;
            }
        }
    }

    chartCanvas.addEventListener('mousemove', handlePointerMove);
    chartCanvas.addEventListener('mouseleave', handlePointerLeave);
    chartCanvas.addEventListener('click', handleClick);

    return {
        setTopics(topics) {
            hoveredIndex = -1;
            aggregateTopics(topics);
            startAnimation();
        },
        setMode(nextMode) {
            mode = nextMode;
            hoveredIndex = -1;
            startAnimation();
        },
        replay() {
            startAnimation();
        },
        pause() {
            stopLoop();
        },
        resume() {
            if (progress < 1) {
                startTime = performance.now() - progress * ANIM_DURATION_MS;
                rafId = requestAnimationFrame(tick);
            } else {
                drawFrame();
            }
        },
        renderImmediate() {
            stopLoop();
            progress = 1;
            drawFrame();
        }
    };
})();

// ---------- Взаємодія з PHP API (збережено з ЛР6–8) ----------

async function requestApi(params = {}, options = {}, withProfile = false) {
    const query = new URLSearchParams({ resource: 'topics', ...params });
    if (options.method === 'POST') options = await ForumSecurity.options(options);
    const response = await fetch('api.php?' + query, options);
    const body = await response.json();
    if (!response.ok || body.success !== true) {
        const error = new Error(body.error || 'Помилка запиту.');
        error.fields = body.errors || {};
        throw error;
    }
    if (withProfile) {
        return {
            topics: body.data,
            metrics: `${response.headers.get('X-Elapsed-Ms')} мс · `
                + `${response.headers.get('X-Peak-Memory-Mb')} МБ · SQL: `
                + `${response.headers.get('X-SQL-Queries')} · Кеш: ${response.headers.get('X-Cache')}`
        };
    }
    return body.data;
}

function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
}

function showStatus(message, isError = false) {
    formStatus.hidden = false;
    formStatus.className = 'flash' + (isError ? ' flash-error' : '');
    formStatus.textContent = message;
}

function markTopicViewed(id) {
    if (!viewedTopicIds.has(id)) {
        viewedTopicIds.add(id);
        saveViewedTopics();
        updateReadProgress();

        const row = results.querySelector(`tr[data-topic-id="${id}"]`);
        if (row && !row.classList.contains('row-viewed')) {
            row.classList.add('row-viewed');
            const titleCell = row.querySelector('.topic-title');
            if (titleCell && !titleCell.querySelector('.label-viewed')) {
                titleCell.append(element('span', 'Переглянуто', 'label label-viewed'));
            }
        }
    }
}

function renderDetails(topic) {
    details.hidden = false;
    selectedId = topic.id;
    const content = document.getElementById('topic-content');
    content.replaceChildren(
        element('p', `#${topic.id} — ${topic.title}`),
        element('p', `Автор: ${topic.author} · Дата: ${topic.created_at}`),
        element('p', topic.is_pinned ? 'Закріплена тема' : 'Звичайна тема')
    );
    triggerOneShotAnimation(details, 'details-panel--open');
}

async function showTopic(id) {
    const request = ++detailRequest;
    try {
        const topic = await requestApi({ id });
        if (request === detailRequest) {
            renderDetails(topic);
            markTopicViewed(topic.id);
        }
    } catch (error) {
        if (request === detailRequest) showStatus(error.message, true);
    }
}

async function pinTopic(id, button) {
    button.disabled = true;
    try {
        const topic = await requestApi({ action: 'pin', id }, { method: 'POST' });
        recentlyPinnedId = id;
        if (selectedId === id) {
            ++detailRequest;
            renderDetails(topic);
        }
        showStatus(`Тему #${id} закріплено.`);
        await loadList();
    } catch (error) {
        showStatus(error.message, true);
    } finally {
        button.disabled = false;
    }
}

function renderTable(topics) {
    results.replaceChildren();
    summary.textContent = `Тем: ${topics.length} · Закріплених: ${topics.filter(t => t.is_pinned).length}`;
    if (topics.length === 0) {
        results.append(element('p', 'Тем не знайдено.', 'empty'));
        return;
    }
    const table = element('table');
    table.append(element('caption', 'Теми форуму', 'visually-hidden'));
    const head = element('thead');
    const header = element('tr');
    ['ID', 'Тема', 'Автор', 'Тем автора', 'Створено', 'Тип', 'Дія'].forEach(text => {
        const th = element('th', text);
        th.scope = 'col';
        header.append(th);
    });
    head.append(header);
    const tbody = element('tbody');
    for (const topic of topics) {
        const row = element('tr');
        row.dataset.topicId = String(topic.id);
        if (viewedTopicIds.has(topic.id)) {
            row.classList.add('row-viewed');
        }
        if (topic.id === recentlyCreatedId) {
            row.classList.add('row--new');
        }
        if (topic.id === recentlyPinnedId) {
            row.classList.add('row--pinned-flash');
        }

        row.append(element('td', topic.id));
        const titleCell = element('td', undefined, 'topic-title');
        const view = element('button', topic.title, 'topic-link');
        view.type = 'button';
        view.addEventListener('click', () => showTopic(topic.id));
        titleCell.append(view);

        if (topic.id === recentlyCreatedId) {
            const newBadge = element('span', 'Нова', 'badge--new');
            titleCell.append(newBadge);
            // Позначка «Нова» плавно згасає через кілька секунд (як у методичці)
            window.setTimeout(() => {
                newBadge.classList.add('badge--fading');
            }, NEW_BADGE_DURATION_MS);
        }
        if (viewedTopicIds.has(topic.id)) {
            titleCell.append(element('span', 'Переглянуто', 'label label-viewed'));
        }

        row.append(titleCell, element('td', topic.author),
            element('td', topic.author_topic_count ?? '—'), element('td', topic.created_at));
        const typeCell = element('td');
        typeCell.append(element('span', topic.is_pinned ? 'Закріплена' : 'Звичайна',
            'label' + (topic.is_pinned ? ' label-hot' : '')));
        const actions = element('td', undefined, 'actions');
        if (!topic.is_pinned) {
            const pin = element('button', 'Закріпити', 'btn btn-outline');
            pin.type = 'button';
            pin.setAttribute('aria-label', `Закріпити тему #${topic.id}`);
            pin.addEventListener('click', () => pinTopic(topic.id, pin));
            actions.append(pin);
        } else {
            actions.textContent = '—';
        }
        row.append(typeCell, actions);
        tbody.append(row);
    }
    table.append(head, tbody);
    results.append(table);
    recentlyPinnedId = null;
}

async function loadList() {
    const request = ++listRequest;
    listStatus.hidden = false;
    listStatus.textContent = 'Завантаження…';
    clearSearchBtn.hidden = search.value.trim() === '';
    try {
        const params = pinnedOnly.checked ? { action: 'pinned' } : { q: search.value.trim() };
        const response = await requestApi(params, {}, true);
        // Стара повільна відповідь не замінює результати нового пошуку.
        if (request !== listRequest) return;
        currentTopics = response.topics;
        renderTable(currentTopics);
        updateReadProgress();
        forumChart.setTopics(currentTopics);
        profile.textContent = response.metrics;
        listStatus.hidden = true;
    } catch (error) {
        if (request !== listRequest) return;
        currentTopics = [];
        results.replaceChildren();
        summary.textContent = '';
        profile.textContent = '';
        updateReadProgress();
        forumChart.setTopics([]);
        listStatus.textContent = error.message;
    }
}

// ---------- Обробники подій ----------

form.addEventListener('submit', async event => {
    event.preventDefault();
    for (const name of ['title', 'author', 'is_pinned']) {
        document.getElementById('error-' + name).textContent = '';
        document.getElementById(name).removeAttribute('aria-invalid');
    }
    formStatus.hidden = true;
    submitBtn.disabled = true;
    try {
        const topic = await requestApi({}, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                title: form.elements.title.value,
                author: form.elements.author.value,
                is_pinned: form.elements.is_pinned.checked ? 1 : 0
            })
        });
        recentlyCreatedId = topic.id;
        form.reset();
        const query = search.value.trim().toLocaleLowerCase('uk');
        const matches = pinnedOnly.checked ? topic.is_pinned === 1
            : topic.author.toLocaleLowerCase('uk').includes(query);
        showStatus(`Тему #${topic.id} додано.` + (matches ? '' : ' Змініть фільтр, щоб побачити її у списку.'));
        await loadList();
    } catch (error) {
        showStatus(error.message, true);
        let focused = false;
        for (const name of ['title', 'author', 'is_pinned']) {
            if (error.fields && error.fields[name]) {
                const input = document.getElementById(name);
                document.getElementById('error-' + name).textContent = error.fields[name];
                input.setAttribute('aria-invalid', 'true');
                if (!focused) {
                    input.focus();
                    focused = true;
                }
            }
        }
    } finally {
        submitBtn.disabled = false;
    }
});

// Очищення підсвічування помилки поля на input після виправлення
for (const name of ['title', 'author']) {
    const input = document.getElementById(name);
    input.addEventListener('input', () => {
        if (input.hasAttribute('aria-invalid')) {
            input.removeAttribute('aria-invalid');
            document.getElementById('error-' + name).textContent = '';
        }
    });
}

search.addEventListener('input', loadList);
clearSearchBtn.addEventListener('click', () => {
    search.value = '';
    clearSearchBtn.hidden = true;
    loadList();
});

pinnedOnly.addEventListener('change', () => {
    search.disabled = pinnedOnly.checked;
    loadList();
});

document.getElementById('refresh').addEventListener('click', loadList);

document.getElementById('close-details').addEventListener('click', () => {
    ++detailRequest;
    selectedId = null;
    details.hidden = true;
});

animationToggle.addEventListener('click', () => {
    animationsPaused = !animationsPaused;
    savePausedState(animationsPaused);
    syncAnimationState();
});

resetViewedBtn.addEventListener('click', () => {
    viewedTopicIds.clear();
    saveViewedTopics();
    updateReadProgress();
    renderTable(currentTopics);
    showStatus('Позначки переглянутих тем скинуто.');
});

replayChartBtn.addEventListener('click', () => {
    if (animationsPaused) {
        animationsPaused = false;
        savePausedState(false);
        syncAnimationState();
    }
    forumChart.replay();
});

chartModeInputs.forEach(radio => {
    radio.addEventListener('change', () => {
        if (radio.checked) {
            forumChart.setMode(radio.value);
        }
    });
});

document.addEventListener('visibilitychange', handleVisibilityChange);
window.addEventListener('forum:themechange', () => forumChart.renderImmediate());

// ---------- Ініціалізація ----------

viewedTopicIds = loadViewedTopics();
animationsPaused = loadPausedState();
syncAnimationState();
handleVisibilityChange();

ForumSecurity.ready.then(state => {
    document.getElementById('is_pinned').disabled = !state.moderator;
    document.getElementById('access-status').textContent = state.moderator
        ? 'Модератор: закріплення дозволено.' : 'Гість: закріплення доступне лише модератору.';
    loadList();
}).catch(error => showStatus(error.message, true));

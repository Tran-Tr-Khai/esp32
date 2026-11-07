(function () {
    const page = document.getElementById('notesPage');
    if (!page) return;
    const CUSTOM_TITLES_STORAGE_KEY = 'notes.customTitles';

    const state = {
        activeNoteId: null,
        activeNoteDate: '',
        history: [],
        customTitles: readCustomTitles(),
        lastSavedContent: '',
        loadToken: 0,
        saveInProgress: false,
        saveQueued: false,
        saveTimer: null,
        ready: false
    };

    const elements = {
        content: document.getElementById('noteContent'),
        meta: document.getElementById('noteMeta'),
        status: document.getElementById('noteStatus'),
        history: document.getElementById('noteHistory'),
        newNote: document.getElementById('newNoteButton')
    };

    async function request(url, options) {
        const response = await fetch(url, {
            credentials: 'same-origin',
            headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
            ...options
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error || 'Unable to complete the request.');
        return payload;
    }
    function readCustomTitles() {
        try {
            const stored = JSON.parse(window.localStorage.getItem(CUSTOM_TITLES_STORAGE_KEY));
            return stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
        } catch (_error) {
            return {};
        }
    }
    function writeCustomTitles() {
        try {
            window.localStorage.setItem(
                CUSTOM_TITLES_STORAGE_KEY,
                JSON.stringify(state.customTitles)
            );
        } catch (_error) {
            // Keep the current title in memory when storage is unavailable.
        }
    }

    function getToday() {
        return localDateKey(new Date());
    }

    function localDateKey(date) {
        return [
            date.getFullYear(),
            String(date.getMonth() + 1).padStart(2, '0'),
            String(date.getDate()).padStart(2, '0')
        ].join('-');
    }

    function parseTimestamp(value) {
        const text = String(value || '').trim();
        if (!text) return null;
        const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(text) ? text + 'T00:00:00' : text);
        return Number.isNaN(date.getTime()) ? null : date;
    }

    function dateKey(value) {
        const match = String(value || '').match(/^\d{4}-\d{2}-\d{2}/);
        return match ? match[0] : '';
    }

    function formatDate(value) {
        const key = dateKey(value);
        if (!key) return '';
        return new Intl.DateTimeFormat(undefined, {
            year: 'numeric',
            month: 'long',
            day: 'numeric'
        }).format(new Date(key + 'T00:00:00'));
    }

    function setStatus(message, type) {
        elements.status.textContent = message;
        elements.status.className = 'notes-status' + (type ? ' notes-status-' + type : '');
    }

    function setMeta(date) {
        elements.meta.textContent = formatDate(date);
    }

    function noteText(content) {
        const template = document.createElement('template');
        template.innerHTML = content || '';
        return (template.content.textContent || '').replace(/\s+/g, ' ').trim();
    }

    function notePreviewTitle(note) {
        const words = noteText(note.content).split(' ').filter(Boolean);
        let title = words.slice(0, 9).join(' ');
        if (words.length > 9 || title.length > 72) {
            title = title.slice(0, 69).trimEnd() + '...';
        }
        return title || 'Empty note';
    }
    function customTitle(note) {
        const localTitle = state.customTitles[String(note.id)];
        if (typeof localTitle === 'string' && localTitle.trim()) return localTitle.trim();
        const serverTitle = String(note.title || '').trim();
        const generatedServerTitle = `Note ${dateKey(note.date || note.createdAt)}`;
        return serverTitle && serverTitle !== generatedServerTitle ? serverTitle : '';
    }
    function historyTitle(note) {
        return customTitle(note) || notePreviewTitle(note);
    }
    function saveCustomTitle(noteId, value) {
        const title = value.trim().slice(0, 200);
        if (title) state.customTitles[String(noteId)] = title;
        else delete state.customTitles[String(noteId)];
        writeCustomTitles();
    }
    function startTitleEdit(item) {
        if (item.querySelector('.notes-history-title-input')) return;
        const note = state.history.find((entry) => String(entry.id) === item.dataset.noteId);
        const title = item.querySelector('.notes-history-snippet');
        if (!note || !title) return;
        const input = document.createElement('input');
        input.className = 'notes-history-title-input';
        input.type = 'text';
        input.maxLength = 200;
        input.value = historyTitle(note);
        input.setAttribute('aria-label', 'Rename note');
        let finished = false;
        const finish = (save) => {
            if (finished) return;
            finished = true;
            if (save) saveCustomTitle(note.id, input.value);
            renderHistory();
        };
        input.addEventListener('click', (event) => event.stopPropagation());
        input.addEventListener('keydown', (event) => {
            event.stopPropagation();
            if (event.key === 'Enter') {
                event.preventDefault();
                finish(true);
            } else if (event.key === 'Escape') {
                event.preventDefault();
                finish(false);
            }
        });
        input.addEventListener('blur', () => finish(false));
        title.replaceWith(input);
        input.focus();
        input.select();
    }

    function renderHistory() {
        elements.history.replaceChildren();
        const notesWithContent = state.history.filter((note) => note && hasText(note.content));

        if (!notesWithContent.length) {
            const empty = document.createElement('p');
            empty.className = 'notes-history-empty';
            empty.textContent = 'No saved notes yet.';
            elements.history.append(empty);
            return;
        }

        const today = new Date(getToday() + 'T00:00:00');
        const recentGroups = [0, -1, -2].map((offset) => {
            const date = new Date(today);
            date.setDate(date.getDate() + offset);
            const key = localDateKey(date);
            return { key, heading: formatDate(key), notes: [] };
        });
        const earlierGroup = { heading: 'Earlier', notes: [] };
        const sortedHistory = notesWithContent
            .map((note, index) => ({
                note,
                index,
                updatedAt:
                    parseTimestamp(note.updatedAt) ||
                    parseTimestamp(note.createdAt) ||
                    parseTimestamp(note.date)
            }))
            .sort((left, right) => {
                if (!left.updatedAt && !right.updatedAt) return left.index - right.index;
                if (!left.updatedAt) return 1;
                if (!right.updatedAt) return -1;
                return right.updatedAt - left.updatedAt || left.index - right.index;
            });

        sortedHistory.forEach(({ note, updatedAt }) => {
            const group = recentGroups.find(
                (entry) => entry.key === (dateKey(note.date) || dateKey(note.createdAt))
            );
            (group || earlierGroup).notes.push(note);
        });

        [...recentGroups, earlierGroup].forEach((group) => {
            if (!group.notes.length) return;
            const heading = document.createElement('p');
            heading.className = 'notes-history-group-heading';
            heading.textContent = group.heading;
            elements.history.append(heading);

            group.notes.forEach((note) => {
                const button = document.createElement('div');
                button.setAttribute('role', 'button');
                button.tabIndex = 0;
                button.className =
                    'notes-history-item' + (note.id === state.activeNoteId ? ' is-active' : '');
                button.dataset.noteId = String(note.id);

                const snippet = document.createElement('span');
                snippet.className = 'notes-history-snippet';
                snippet.textContent = historyTitle(note);

                button.append(snippet);
                elements.history.append(button);
            });
        });
    }

    async function refreshHistory() {
        try {
            const payload = await request('/notes/api/notes');
            state.history = (payload.notes || []).filter((note) => note && hasText(note.content));
            renderHistory();
        } catch (error) {
            if (!state.history.length) {
                elements.history.replaceChildren();
                const empty = document.createElement('p');
                empty.className = 'notes-history-empty';
                empty.textContent = error.message;
                elements.history.append(empty);
            }
        }
    }

    function setEditor(note) {
        state.activeNoteId = note ? note.id : null;
        state.activeNoteDate = note
            ? dateKey(note.date || note.createdAt) || getToday()
            : getToday();
        elements.content.innerHTML = note ? note.content || '' : '';
        state.lastSavedContent = elements.content.innerHTML;
        setMeta(state.activeNoteDate);
        setStatus('');
        renderHistory();
    }

    function queueSave(delay) {
        if (!state.ready) return;
        window.clearTimeout(state.saveTimer);
        state.saveTimer = window.setTimeout(
            () => {
                state.saveTimer = null;
                saveCurrentNote();
            },
            delay == null ? 500 : delay
        );
    }

    async function openNote(id, focusEditor = false) {
        const loadToken = ++state.loadToken;
        state.ready = false;
        window.clearTimeout(state.saveTimer);
        state.saveTimer = null;
        elements.content.contentEditable = 'false';
        setStatus('Loading...', 'loading');

        try {
            const note = await request('/notes/api/notes/' + id);
            if (loadToken !== state.loadToken) return;
            setEditor(note);
            state.ready = true;
        } catch (error) {
            if (loadToken === state.loadToken) setStatus(error.message, 'error');
        } finally {
            if (loadToken === state.loadToken) {
                elements.content.contentEditable = String(state.ready);
            }
            if (focusEditor && state.ready) elements.content.focus();
        }
    }

    function startNewNote() {
        ++state.loadToken;
        state.ready = true;
        window.clearTimeout(state.saveTimer);
        state.saveTimer = null;
        setEditor(null);
        elements.content.contentEditable = 'true';
        elements.content.focus();
    }

    function hasText(content) {
        return noteText(content).length > 0 || /<img\b[^>]*\bsrc\s*=/i.test(content || '');
    }

    async function saveCurrentNote() {
        if (!state.ready) return;
        if (state.saveInProgress) {
            state.saveQueued = true;
            return;
        }

        const date = state.activeNoteDate || getToday();
        const content = elements.content.innerHTML;
        if (content === state.lastSavedContent) return;

        if (!hasText(content)) {
            if (!state.activeNoteId) {
                state.lastSavedContent = content;
                setStatus('');
                return;
            }

            const noteId = state.activeNoteId;
            const loadToken = state.loadToken;
            state.saveInProgress = true;
            setStatus('Saving...', 'loading');
            try {
                await request('/notes/api/notes/' + noteId, { method: 'DELETE' });
                if (loadToken === state.loadToken && elements.content.innerHTML === content) {
                    setEditor(null);
                    setStatus('Saved', 'success');
                    await refreshHistory();
                }
            } catch (error) {
                if (loadToken === state.loadToken) setStatus(error.message, 'error');
            } finally {
                state.saveInProgress = false;
                if (state.saveQueued) {
                    state.saveQueued = false;
                    queueSave(0);
                }
            }
            return;
        }

        state.saveInProgress = true;
        const loadToken = state.loadToken;
        setStatus('Saving...', 'loading');
        const url = state.activeNoteId
            ? '/notes/api/notes/' + state.activeNoteId
            : '/notes/api/notes';
        const method = state.activeNoteId ? 'PUT' : 'POST';

        try {
            const note = await request(url, {
                method,
                body: JSON.stringify({ date, content })
            });
            if (loadToken !== state.loadToken) return;

            state.activeNoteId = note.id;
            state.activeNoteDate = dateKey(note.date || note.createdAt) || date;
            state.lastSavedContent = note.content;
            setMeta(state.activeNoteDate);
            if (elements.content.innerHTML === content) {
                if (content !== note.content) elements.content.innerHTML = note.content;
                setStatus('Saved', 'success');
            } else {
                setStatus('Saving latest changes...', 'loading');
                state.saveQueued = true;
            }
            await refreshHistory();
        } catch (error) {
            if (loadToken === state.loadToken) setStatus(error.message, 'error');
        } finally {
            state.saveInProgress = false;
            if (state.saveQueued) {
                state.saveQueued = false;
                queueSave(0);
            }
        }
    }

    function insertPlainText(text) {
        const fragment = document.createDocumentFragment();
        text.split(/\r?\n/).forEach((line, index) => {
            if (index) fragment.appendChild(document.createElement('br'));
            fragment.appendChild(document.createTextNode(line));
        });
        return fragment;
    }

    function normalizeChatLayout(root) {
        if (!root.querySelector('[data-d-component]')) return;

        root.querySelectorAll('[hidden], [data-d-image-loading]').forEach((node) => node.remove());
        root.querySelectorAll('[data-d-component="image"]').forEach((node) => {
            const image = node.querySelector('img');
            if (image) node.replaceChildren(image);
        });

        root.querySelectorAll('*').forEach((node) => {
            const component = node.getAttribute('data-d-component');
            const sourceStyle = node.getAttribute('style') || '';
            const widthMatch = sourceStyle.match(
                /(?:^|;)\s*width\s*:\s*((?:0|[1-9]\d{0,2}(?:\.\d+)?)%)\s*(?:;|$)/i
            );
            const gridColumnsMatch = sourceStyle.match(
                /(?:^|;)\s*grid-template-columns\s*:\s*repeat\(\s*(\d+)\s*,/i
            );
            const isProgressFill =
                component === 'box' &&
                widthMatch &&
                /(?:^|;)\s*height\s*:\s*100%\s*(?:;|$)/i.test(sourceStyle);
            const isProgressTrack =
                component === 'box' &&
                node.hasAttribute('data-d-clip') &&
                Boolean(node.querySelector(':scope > [data-d-component="box"]'));
            const isMetricCard =
                component === 'box' &&
                node.parentElement?.getAttribute('data-d-component') === 'grid-item';
            const isImageContainer =
                component === 'box' &&
                node.hasAttribute('data-d-clip') &&
                Boolean(node.querySelector(':scope > [data-d-component="image"]'));
            const isGridItemWide =
                component === 'grid-item' &&
                /(?:^|;)\s*--grid-item-column\s*:\s*span\s+2\s*(?:;|$)/i.test(sourceStyle);
            const isProgressGroup =
                component === 'box' &&
                Boolean(node.querySelector(':scope > [data-d-component="row"]')) &&
                Boolean(node.querySelector(':scope > [data-d-component="box"][data-d-clip]'));
            const classes = [];

            if (component === 'row') classes.push('row');
            if (
                (['box', 'col', 'radio-group'].includes(component) &&
                    !isProgressFill &&
                    !isProgressTrack) ||
                (!component && node.getAttribute('data-d-direction') === 'col')
            ) {
                classes.push('column');
            }
            if (['image', 'badge', 'divider', 'text', 'title'].includes(component))
                classes.push(component);
            if (
                ['dashboard', 'dashboard-card'].includes(component) ||
                (component === 'box' && node.hasAttribute('data-d-has-border'))
            ) {
                classes.push('dashboard');
            }
            if (['grid', 'dashboard-grid', 'stat-grid'].includes(component)) classes.push('grid');
            if (['grid-item', 'metric', 'kpi', 'stat'].includes(component)) classes.push('metric');
            if (gridColumnsMatch && component === 'grid') {
                const columnCount = Number(gridColumnsMatch[1]);
                if (columnCount >= 2 && columnCount <= 4) classes.push(`grid-cols-${columnCount}`);
            }
            if (isImageContainer) classes.push('media');
            if (isGridItemWide) classes.push('grid-item-wide');
            if (['progress', 'progress-bar', 'meter'].includes(component)) classes.push('progress');
            if (['progress-track', 'track'].includes(component)) classes.push('progress-track');
            if (['progress-fill', 'fill'].includes(component)) classes.push('progress-fill');
            if (['progress-label', 'label'].includes(component)) classes.push('progress-label');
            if (isProgressTrack) classes.push('progress-track');
            if (isProgressFill) classes.push('progress-fill');
            if (isMetricCard) classes.push('metric-card');
            if (isProgressGroup) classes.push('progress-group');
            if (component === 'row' && node.getAttribute('data-d-justify') === 'between')
                classes.push('space-between');
            if (component === 'row' && node.getAttribute('data-d-align') === 'center')
                classes.push('center');
            if (
                node.hasAttribute('data-d-default-strong') ||
                /^(medium|semibold|bold)$/.test(node.getAttribute('data-d-weight') || '')
            ) {
                classes.push('strong');
            }
            if (/^(sm|xs|2xs|3xs)$/.test(node.getAttribute('data-d-size') || ''))
                classes.push('muted');
            if (node.hasAttribute('data-d-inline')) classes.push('inline');

            if (!classes.length) return;
            node.className = classes.map((name) => `notes-chat-${name}`).join(' ');
            if (isProgressFill && widthMatch) {
                node.setAttribute('style', `width:${widthMatch[1]}`);
            } else {
                node.removeAttribute('style');
            }
        });

        const firstElement = root.firstElementChild;
        const firstElementIsComponent = firstElement?.getAttribute('data-d-component');
        const firstElementIsChatWrapper =
            firstElement?.tagName === 'DIV' &&
            Boolean(firstElement.querySelector('[data-d-component]'));
        if (firstElementIsComponent || firstElementIsChatWrapper) {
            firstElement.classList.add('notes-chat-root');
            if (firstElement.classList.contains('notes-chat-dashboard')) {
                firstElement.classList.add('notes-chat-compact');
            } else {
                firstElement.classList.remove('notes-chat-compact');
            }
        }
    }

    function sanitizePastedHtml(html) {
        const allowedTags = new Set([
            'a',
            'b',
            'blockquote',
            'br',
            'code',
            'del',
            'div',
            'em',
            'h1',
            'h2',
            'h3',
            'h4',
            'h5',
            'h6',
            'hr',
            'i',
            'img',
            'input',
            'li',
            'ol',
            'p',
            'pre',
            'progress',
            's',
            'span',
            'strong',
            'table',
            'tbody',
            'td',
            'th',
            'thead',
            'tr',
            'u',
            'ul'
        ]);
        const allowedStyleProperties = new Set([
            'align-items',
            'background-color',
            'aspect-ratio',
            'border',
            'border-bottom',
            'border-left',
            'border-radius',
            'border-right',
            'border-top',
            'color',
            'display',
            'flex-direction',
            'flex-flow',
            'flex-wrap',
            'font-family',
            'font-size',
            'font-style',
            'font-weight',
            'gap',
            'justify-content',
            'line-height',
            'list-style-type',
            'margin-bottom',
            'margin-top',
            'object-fit',
            'object-position',
            'overflow-wrap',
            'padding',
            'padding-bottom',
            'padding-left',
            'padding-right',
            'padding-top',
            'text-align',
            'text-decoration',
            'vertical-align',
            'width',
            'white-space'
        ]);
        const sanitizeStyle = (value) =>
            String(value || '')
                .split(';')
                .flatMap((declaration) => {
                    const colon = declaration.indexOf(':');
                    const property = declaration.slice(0, colon).trim().toLowerCase();
                    const cssValue = declaration.slice(colon + 1).trim();
                    if (
                        !allowedStyleProperties.has(property) ||
                        !cssValue ||
                        cssValue.length > 500 ||
                        !/^[a-z0-9\s#.,()%+\/\-]+$/i.test(cssValue) ||
                        /url|expression|var\(|attr\(|image|paint/i.test(cssValue)
                    ) {
                        return [];
                    }
                    return `${property}:${cssValue}`;
                })
                .join(';');
        const template = document.createElement('template');
        template.innerHTML = html;
        normalizeChatLayout(template.content);
        template.content
            .querySelectorAll('script,style,iframe,object,embed,svg,math,form')
            .forEach((node) => node.remove());
        template.content.querySelectorAll('*').forEach((element) => {
            const tagName = element.tagName.toLowerCase();
            const role = (element.getAttribute('role') || '').toLowerCase();
            if (role === 'checkbox' && tagName !== 'input') {
                const state =
                    element.getAttribute('aria-checked') ||
                    element.getAttribute('data-state') ||
                    element.getAttribute('data-checked') ||
                    '';
                const checkbox = document.createElement('input');
                checkbox.type = 'checkbox';
                if (/^(true|checked)$/i.test(state)) checkbox.setAttribute('checked', '');
                const children = [...element.childNodes];
                element.replaceWith(checkbox, ...children);
                return;
            }
            if (!allowedTags.has(element.tagName.toLowerCase())) {
                element.replaceWith(...element.childNodes);
                return;
            }

            const classes = [...element.classList].filter((name) =>
                /^notes-chat-(root|compact|row|column|panel|image|media|strong|muted|badge|divider|radio|choice|button|inline|text|title|time|citation|dashboard|grid|grid-cols-[234]|grid-item-wide|metric|metric-card|progress|progress-group|progress-track|progress-fill|progress-label|space-between|center)$/.test(
                    name
                )
            );
            const href = element.getAttribute('href');
            const src = element.getAttribute('src');
            const alt = element.getAttribute('alt');
            const style = sanitizeStyle(element.getAttribute('style'));
            const inputType = (element.getAttribute('type') || '').toLowerCase();
            const checked = element.hasAttribute('checked');
            const colspan = element.getAttribute('colspan');
            const rowspan = element.getAttribute('rowspan');
            const listStart = element.getAttribute('start');
            [...element.attributes].forEach((attribute) => element.removeAttribute(attribute.name));
            if (classes.length) element.className = classes.join(' ');
            if (tagName === 'input') {
                if (inputType !== 'checkbox') {
                    element.remove();
                    return;
                }
                element.setAttribute('type', 'checkbox');
                if (checked) element.setAttribute('checked', '');
                return;
            }
            if (tagName === 'a' && href && /^(https?:\/\/|mailto:|\/|#)/i.test(href)) {
                element.setAttribute('href', href);
                element.setAttribute('target', '_blank');
                element.setAttribute('rel', 'noreferrer');
            }
            if (style) element.setAttribute('style', style);
            if (['td', 'th'].includes(tagName)) {
                if (/^[1-9]\d*$/.test(colspan || '')) element.setAttribute('colspan', colspan);
                if (/^[1-9]\d*$/.test(rowspan || '')) element.setAttribute('rowspan', rowspan);
            }
            if (tagName === 'ol' && /^[1-9]\d*$/.test(listStart || '')) {
                element.setAttribute('start', listStart);
            }
            if (
                tagName === 'img' &&
                src &&
                /^(https?:\/\/|data:image\/(?:png|jpe?g|gif|webp);base64,)/i.test(src)
            ) {
                element.setAttribute('src', src);
                if (alt) element.setAttribute('alt', alt);
            } else if (tagName === 'img') {
                element.remove();
            }
        });
        return template.innerHTML;
    }

    function readClipboardImage(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.addEventListener('load', () => resolve(reader.result));
            reader.addEventListener('error', () => reject(reader.error));
            reader.readAsDataURL(file);
        });
    }

    function hasUsablePastedHtml(html) {
        const template = document.createElement('template');
        template.innerHTML = html;
        return Boolean(
            (template.content.textContent || '').trim() ||
            template.content.querySelector('img[src], input[type="checkbox"]')
        );
    }

    elements.history.addEventListener('click', (event) => {
        const item = event.target.closest('[data-note-id]');
        if (!item || event.target.closest('.notes-history-title-input')) return;
        const title = event.target.closest('.notes-history-snippet');
        if (title && event.detail === 2) return;
        openNote(item.dataset.noteId, event.detail === 2);
    });
    elements.history.addEventListener('keydown', (event) => {
        if (event.target.closest('.notes-history-title-input')) return;
        if (event.key !== 'Enter' && event.key !== ' ') return;
        const item = event.target.closest('[data-note-id]');
        if (!item) return;
        event.preventDefault();
        openNote(item.dataset.noteId);
    });
    elements.history.addEventListener('dblclick', (event) => {
        const title = event.target.closest('.notes-history-snippet');
        if (!title) return;
        const item = title.closest('[data-note-id]');
        if (!item) return;
        event.preventDefault();
        event.stopPropagation();
        startTitleEdit(item);
    });

    elements.newNote.addEventListener('click', startNewNote);
    elements.content.addEventListener('input', () => {
        if (!state.ready) return;
        setStatus('Unsaved changes');
        queueSave();
    });
    elements.content.addEventListener('change', (event) => {
        if (!(event.target instanceof HTMLInputElement) || event.target.type !== 'checkbox') {
            return;
        }
        if (event.target.checked) event.target.setAttribute('checked', '');
        else event.target.removeAttribute('checked');
        elements.content.dispatchEvent(new Event('input', { bubbles: true }));
    });
    elements.content.addEventListener('keydown', (event) => {
        const modifier = event.ctrlKey || event.metaKey;
        if (!modifier) return;
        const key = event.key.toLowerCase();
        let command = '';

        if (key === 's' && !event.shiftKey) {
            event.preventDefault();
            window.clearTimeout(state.saveTimer);
            state.saveTimer = null;
            saveCurrentNote();
            return;
        }
        if (key === 'b') command = 'bold';
        if (key === 'i') command = 'italic';
        if (key === 'u') command = 'underline';
        if (key === 's' && event.shiftKey) command = 'strikeThrough';
        if (event.shiftKey && key === '7') command = 'insertOrderedList';
        if (event.shiftKey && key === '8') command = 'insertUnorderedList';
        if (!command) return;

        event.preventDefault();
        document.execCommand(command, false, null);
        elements.content.dispatchEvent(new Event('input', { bubbles: true }));
    });
    elements.content.addEventListener('paste', async (event) => {
        event.preventDefault();
        if (!state.ready) return;
        const html = event.clipboardData?.getData('text/html');
        const text = event.clipboardData?.getData('text/plain') || '';
        const selection = window.getSelection();
        if (!selection?.rangeCount) return;
        const range = selection.getRangeAt(0).cloneRange();
        const loadToken = state.loadToken;
        let insertionHtml = '';
        let insertionText = '';
        const sanitizedHtml = html ? sanitizePastedHtml(html) : '';
        if (hasUsablePastedHtml(sanitizedHtml)) {
            insertionHtml = sanitizedHtml;
        } else {
            const imageItem = [...(event.clipboardData?.items || [])].find(
                (item) => item.kind === 'file' && /^image\/(png|jpe?g|gif|webp)$/i.test(item.type)
            );
            if (imageItem) {
                try {
                    const imageUrl = await readClipboardImage(imageItem.getAsFile());
                    const image = document.createElement('img');
                    image.src = imageUrl;
                    image.alt = '';
                    insertionHtml = image.outerHTML;
                } catch {
                    return;
                }
            } else {
                insertionText = text;
            }
        }
        if (
            loadToken !== state.loadToken ||
            !elements.content.contains(range.commonAncestorContainer)
        )
            return;
        selection.removeAllRanges();
        selection.addRange(range);
        const inserted = insertionHtml
            ? document.execCommand('insertHTML', false, insertionHtml)
            : document.execCommand('insertText', false, insertionText);
        if (!inserted) {
            const fallback = insertionHtml
                ? (() => {
                      const template = document.createElement('template');
                      template.innerHTML = insertionHtml;
                      return template.content;
                  })()
                : insertPlainText(insertionText);
            range.deleteContents();
            range.insertNode(fallback);
            range.collapse(false);
            selection.removeAllRanges();
            selection.addRange(range);
        }
        elements.content.dispatchEvent(new Event('input', { bubbles: true }));
    });

    async function initialize() {
        try {
            const payload = await request('/notes/api/notes');
            state.history = (payload.notes || []).filter((note) => note && hasText(note.content));
            renderHistory();
            const todayNote = state.history.find(
                (note) => dateKey(note.date || note.createdAt) === getToday()
            );
            if (todayNote) await openNote(todayNote.id);
            else {
                setEditor(null);
                state.ready = true;
                elements.content.contentEditable = 'true';
            }
        } catch (error) {
            setEditor(null);
            state.ready = true;
            elements.content.contentEditable = 'true';
            setStatus(error.message, 'error');
        }
    }

    initialize();
})();

(() => {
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
        'aspect-ratio',
        'background-color',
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

    function progressWidth(node) {
        const value =
            node.getAttribute('data-d-value') ||
            node.getAttribute('data-value') ||
            node.getAttribute('aria-valuenow');
        const max =
            node.getAttribute('data-d-max') ||
            node.getAttribute('data-max') ||
            node.getAttribute('aria-valuemax') ||
            '100';
        const numericValue = Number.parseFloat(value);
        const numericMax = Number.parseFloat(max);
        if (Number.isFinite(numericValue) && Number.isFinite(numericMax) && numericMax > 0) {
            return `${Math.min(100, Math.max(0, (numericValue / numericMax) * 100))}%`;
        }
        const width = node.style?.width || '';
        return /^(?:0|[1-9]\d{0,2}(?:\.\d+)?)%$/.test(width.trim()) ? width.trim() : '';
    }

    function sanitizeStyle(value) {
        return String(value || '')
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
    }

    function isSafeUrl(value, image = false) {
        return image
            ? /^(https?:|data:image\/(?:png|jpe?g|gif|webp);base64,)/i.test(value)
            : /^(https?:\/\/|mailto:|\/|#)/i.test(value);
    }

    function normalizeChatLayout(root) {
        // Map labels and gesture instructions live outside the canvas.
        root.querySelectorAll(
            '[data-d-component="map"], [data-w-component="map"], [data-client-defined-widget="map"], [data-testid="businesses-map-widget"], .mapboxgl-map, .maplibregl-map, .mapboxgl-control-container, .maplibregl-control-container'
        ).forEach((node) => node.remove());
        if (!root.querySelector('[data-d-component]')) return;
        const isDashboard = Boolean(root.querySelector('[data-d-has-border]'));
        root.className = isDashboard ? 'notes-chat-root notes-chat-compact' : 'notes-chat-root';
        root.querySelectorAll('[hidden], [data-d-image-loading]').forEach((node) => node.remove());
        root.querySelectorAll('[data-d-component="badge"]').forEach((node) => {
            const icon = node.querySelector('[data-d-component="favicon"] img');
            if (!icon) return;
            const originalLink = node.closest('a[href]') || node.querySelector('a[href]');
            let href = '';
            try {
                if (originalLink) {
                    const url = new URL(originalLink.getAttribute('href'), location.href);
                    if (/^https?:$/.test(url.protocol)) href = url.href;
                } else {
                    const favicon = new URL(icon.getAttribute('src'), location.href);
                    const domain = favicon.searchParams.get('domain');
                    if (
                        favicon.hostname === 'www.google.com' &&
                        favicon.pathname === '/s2/favicons' &&
                        domain
                    ) {
                        const url = new URL(domain.includes('://') ? domain : `https://${domain}`);
                        if (/^https?:$/.test(url.protocol)) href = url.origin;
                    }
                }
            } catch {
                // A missing or malformed URL leaves a readable, unlinked source label.
            }
            const citation = document.createElement(href && !node.closest('a') ? 'a' : 'span');
            citation.className = 'notes-chat-citation';
            if (citation.tagName === 'A') citation.setAttribute('href', href);
            const label = document.createElement('span');
            label.textContent = node.textContent
                .replace(/\s+/g, ' ')
                .replace(/\s*\+\d+\s*$/, '')
                .trim();
            citation.append(icon.cloneNode(true), label);
            node.replaceWith(citation);
        });
        root.querySelectorAll('[data-d-component="image"]').forEach((node) => {
            const image = node.querySelector('img');
            if (image) node.replaceChildren(image);
        });
        // ponytail: support the sampled DOM vocabulary; add mappings for new widget types.
        root.querySelectorAll('*').forEach((node) => {
            const component = node.getAttribute('data-d-component');
            const sourceStyle = node.getAttribute('style') || '';
            const gridColumnsMatch = sourceStyle.match(
                /(?:^|;)\s*grid-template-columns\s*:\s*repeat\(\s*(\d+)\s*,/i
            );
            const isProgressFill =
                component === 'box' &&
                Boolean(progressWidth(node)) &&
                /100%/.test(node.style?.height || '');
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
            )
                classes.push('column');
            if (['image', 'badge', 'divider', 'text', 'title'].includes(component))
                classes.push(component);
            if (
                ['dashboard', 'dashboard-card'].includes(component) ||
                (component === 'box' && node.hasAttribute('data-d-has-border'))
            )
                classes.push('dashboard');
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
            if (node.hasAttribute('data-d-has-border')) classes.push('panel');
            if (
                node.hasAttribute('data-d-default-strong') ||
                /^(medium|semibold|bold)$/.test(node.getAttribute('data-d-weight') || '')
            )
                classes.push('strong');
            if (/^(sm|xs|2xs|3xs)$/.test(node.getAttribute('data-d-size') || ''))
                classes.push('muted');
            if (node.hasAttribute('data-d-inline')) classes.push('inline');
            if (component === 'box' && node.querySelector(':scope > [data-d-component="icon"]'))
                classes.push('time');
            const role = node.getAttribute('role');
            if (role === 'radio') {
                const marker = document.createElement('span');
                marker.className = 'notes-chat-radio';
                marker.textContent =
                    node.getAttribute('aria-checked') === 'true' ? '\u25cf' : '\u25cb';
                node.replaceWith(marker);
                return;
            }
            if (
                component === 'button' ||
                (node.tagName === 'LABEL' && node.closest('[data-d-component="radio"]'))
            ) {
                const replacement = document.createElement('div');
                replacement.className =
                    component === 'button' ? 'notes-chat-button' : 'notes-chat-choice';
                replacement.append(...node.childNodes);
                node.replaceWith(replacement);
                return;
            }
            if (classes.length) {
                const width = classes.includes('progress-fill') ? progressWidth(node) : '';
                node.className = classes.map((name) => `notes-chat-${name}`).join(' ');
                node.removeAttribute('style');
                if (width) node.setAttribute('style', `width:${width}`);
            }
        });
    }

    function cleanSnapshot(root) {
        root.querySelectorAll('script,style,iframe,object,embed,svg,math,canvas,form').forEach(
            (node) => node.remove()
        );

        root.querySelectorAll('*').forEach((element) => {
            const tagName = element.tagName.toLowerCase();
            const role = (element.getAttribute('role') || '').toLowerCase();
            if (role === 'checkbox' && tagName !== 'input') {
                const checkbox = document.createElement('input');
                checkbox.type = 'checkbox';
                const checked =
                    element.getAttribute('aria-checked') ||
                    element.getAttribute('data-state') ||
                    element.getAttribute('data-checked') ||
                    '';
                if (/^(true|checked)$/i.test(checked)) checkbox.checked = true;
                element.replaceWith(checkbox, ...element.childNodes);
                return;
            }
            if (!allowedTags.has(tagName)) {
                element.replaceWith(...element.childNodes);
                return;
            }

            const classes = [...element.classList].filter((name) =>
                /^notes-chat-(root|compact|row|column|panel|image|media|strong|muted|badge|divider|radio|choice|button|inline|text|title|time|citation|dashboard|grid|grid-cols-[234]|grid-item-wide|metric|metric-card|progress|progress-group|progress-track|progress-fill|progress-label|space-between|center)$/.test(
                    name
                )
            );
            const href = element.getAttribute('href') || '';
            const src = element.getAttribute('src') || '';
            const alt = element.getAttribute('alt') || '';
            const style = sanitizeStyle(element.getAttribute('style'));
            const inputType = (element.getAttribute('type') || '').toLowerCase();
            const checked = element.hasAttribute('checked');
            const colspan = element.getAttribute('colspan') || '';
            const rowspan = element.getAttribute('rowspan') || '';
            const listStart = element.getAttribute('start') || '';
            [...element.attributes].forEach((attribute) => element.removeAttribute(attribute.name));
            if (classes.length) element.className = classes.join(' ');

            if (tagName === 'input') {
                if (inputType !== 'checkbox') {
                    element.remove();
                    return;
                }
                element.type = 'checkbox';
                if (checked) element.setAttribute('checked', '');
                return;
            }
            if (tagName === 'a' && isSafeUrl(href)) {
                element.setAttribute('href', href);
                element.setAttribute('target', '_blank');
                element.setAttribute('rel', 'noreferrer');
            }
            if (tagName === 'img' && isSafeUrl(src, true)) {
                element.setAttribute('src', new URL(src, location.href).href);
                if (alt) element.setAttribute('alt', alt);
            } else if (tagName === 'img') {
                element.remove();
                return;
            }
            if (style) element.setAttribute('style', style);
            if (tagName === 'td' || tagName === 'th') {
                if (/^[1-9]\d*$/.test(colspan)) element.setAttribute('colspan', colspan);
                if (/^[1-9]\d*$/.test(rowspan)) element.setAttribute('rowspan', rowspan);
            }
            if (tagName === 'ol' && /^[1-9]\d*$/.test(listStart)) {
                element.setAttribute('start', listStart);
            }
        });
    }

    document.addEventListener(
        'copy',
        (event) => {
            const selection = window.getSelection();
            if (!selection || selection.isCollapsed || !event.clipboardData) return;

            const range = selection.getRangeAt(0);
            const wrapper = document.createElement('div');
            wrapper.appendChild(range.cloneContents());
            normalizeChatLayout(wrapper);
            cleanSnapshot(wrapper);

            const html = (wrapper.className ? wrapper.outerHTML : wrapper.innerHTML).trim();
            const text = selection.toString();
            if (!html || (!text.trim() && !wrapper.querySelector('img[src]'))) return;

            event.clipboardData.setData('text/html', html);
            event.clipboardData.setData('text/plain', text);
            event.preventDefault();
        },
        true
    );
})();

(() => {
    document.querySelectorAll('table[data-resize-key]').forEach((table) => {
        const tableWrap = table.closest('.mro-data-table-wrap');
        const tableHead = table.tHead;
        const syncScrollbarHeaderHeight = () => {
            if (tableWrap && tableHead) {
                const height = tableHead.getBoundingClientRect().height;
                if (height > 0) {
                    tableWrap.style.setProperty('--mro-scrollbar-header-height', `${height}px`);
                }
            }
        };
        syncScrollbarHeaderHeight();

        const headerRow = Number(table.dataset.resizeHeaderRow || 0);
        const headers = [...(table.tHead?.rows[headerRow]?.cells || [])];
        if (!headers.length) return;
        tableWrap?.classList.add('mro-table-overflow-managed');
        const minimums = (table.dataset.minWidths || '').split(',').map(Number);
        const defaults = (table.dataset.defaultWidths || '').split(',').map(Number);
        const hasConfiguredDefaults =
            defaults.length === headers.length && defaults.every(Number.isFinite);
        const fillWeights = table.dataset.fillWeights
            ? table.dataset.fillWeights.split(',').map((value) => Math.max(0, Number(value) || 0))
            : [];
        const totalFillWeight = fillWeights.reduce((sum, weight) => sum + weight, 0);
        const hasFlexibleFill = fillWeights.length === headers.length && totalFillWeight > 0;
        const syncHorizontalOverflow = () => {
            if (!tableWrap) return;
            tableWrap.classList.toggle(
                'has-horizontal-overflow',
                tableWrap.scrollWidth > tableWrap.clientWidth + 1
            );
        };
        const key = table.dataset.resizeKey;
        let saved = null;
        try {
            saved = JSON.parse(localStorage.getItem(key));
        } catch {
            /* Storage may be unavailable. */
        }
        // Older preferences only stored the column widths.
        const savedWidths = Array.isArray(saved) ? saved : saved?.widths;
        const hasSavedWidths =
            Array.isArray(savedWidths) &&
            savedWidths.length === headers.length &&
            savedWidths.every(Number.isFinite);
        let endGap = Math.max(0, Number(saved?.endGap) || 0);
        let widths = headers.map((header, index) => {
            const min = minimums[index] || 80;
            // Independent fractional widths can round up to a table wider than its wrapper.
            const measured = Math.max(min, Math.floor(header.getBoundingClientRect().width));
            if (Number.isFinite(savedWidths?.[index]))
                return Math.max(min, Math.min(1200, savedWidths[index]));
            const configuredDefault = defaults[index];
            return Number.isFinite(configuredDefault)
                ? Math.max(min, Math.min(1200, configuredDefault))
                : measured;
        });
        let appliedWidths = [...widths];
        const group = document.createElement('colgroup');
        widths.forEach(() => group.append(document.createElement('col')));
        table.prepend(group);
        table.classList.add('is-resizable');
        const apply = () => {
            const availableWidth = table.parentElement?.clientWidth || 0;
            let displayWidths = widths;
            const contentWidth = widths.reduce((sum, width) => sum + width, 0);
            if (hasConfiguredDefaults && !hasSavedWidths && availableWidth < contentWidth) {
                const minimumTotal = widths.reduce(
                    (sum, width, index) => sum + Math.min(width, minimums[index] || 80),
                    0
                );
                const shrinkableWidth = contentWidth - minimumTotal;
                const shrinkWidth = Math.min(contentWidth - availableWidth, shrinkableWidth);
                displayWidths = widths.map((width, index) => {
                    const shrinkable = width - Math.min(width, minimums[index] || 80);
                    return width - (shrinkableWidth ? (shrinkWidth * shrinkable) / shrinkableWidth : 0);
                });
            }
            const displayContentWidth = displayWidths.reduce((sum, width) => sum + width, 0);
            const freeWidth = Math.max(0, availableWidth - displayContentWidth - endGap);
            appliedWidths = displayWidths.map((width, index) =>
                hasFlexibleFill ? width + (freeWidth * fillWeights[index]) / totalFillWeight : width
            );
            appliedWidths.forEach((width, index) => {
                const column = group.children[index];
                column.style.width = `${width}px`;
            });
            table.style.width = appliedWidths.reduce((sum, width) => sum + width, 0) + 'px';
            syncHorizontalOverflow();
            if (table.classList.contains('mro-repair-table')) {
                const firstColumnWidth =
                    headers[0]?.getBoundingClientRect().width || appliedWidths[0];
                table.style.setProperty('--mro-repair-first-width', `${firstColumnWidth}px`);
            }
        };
        const save = () => {
            try {
                localStorage.setItem(key, JSON.stringify({ widths, endGap }));
            } catch {
                /* Widths remain until navigation. */
            }
        };
        // Start from the visible columns, including any extra space distributed on layout.
        const resizeColumn = (index, initial, delta) => {
            const minimum = minimums[index] || 80;
            const target = Math.max(minimum, Math.min(1200, initial[index] + delta));
            const last = widths.length - 1;
            widths = [...initial];
            widths[index] = target;
            if (hasFlexibleFill) {
                const available = table.parentElement.clientWidth;
                const spare = Math.max(
                    0,
                    available - widths.reduce((sum, width) => sum + width, 0)
                );
                // A drag on the last edge changes the table width itself.
                endGap = index === last ? spare : 0;
                if (index !== last) widths[last] += spare;
            }
            apply();
        };
        apply();
        if (window.ResizeObserver) {
            const tableLayoutObserver = new ResizeObserver(() => {
                if (hasFlexibleFill) apply();
                syncScrollbarHeaderHeight();
            });
            if (tableHead) tableLayoutObserver.observe(tableHead);
            if (hasFlexibleFill && tableWrap) tableLayoutObserver.observe(tableWrap);
        }
        headers.forEach((header, index) => {
            const grip = document.createElement('span');
            grip.className = 'mro-column-grip';
            grip.tabIndex = 0;
            grip.setAttribute('role', 'separator');
            grip.setAttribute('aria-orientation', 'vertical');
            grip.setAttribute('aria-label', `Thay đổi độ rộng cột ${header.textContent.trim()}`);
            grip.title = 'Kéo để đổi độ rộng cột';
            header.append(grip);
            grip.addEventListener('pointerdown', (event) => {
                if (event.button !== 0) return;
                event.preventDefault();
                event.stopPropagation();
                const startX = event.clientX;
                const initial = appliedWidths;
                document.body.classList.add('mro-table-resizing');
                const move = (current) => {
                    if (current.pointerId !== event.pointerId) return;
                    resizeColumn(index, initial, current.clientX - startX);
                };
                const end = (current) => {
                    if (current.pointerId !== event.pointerId) return;
                    window.removeEventListener('pointermove', move, true);
                    window.removeEventListener('pointerup', end, true);
                    window.removeEventListener('pointercancel', end, true);
                    document.body.classList.remove('mro-table-resizing');
                    if (grip.hasPointerCapture?.(event.pointerId)) {
                        grip.releasePointerCapture(event.pointerId);
                    }
                    save();
                };
                try {
                    grip.setPointerCapture(event.pointerId);
                } catch {
                    /* Window listeners still handle the drag if capture is unavailable. */
                }
                window.addEventListener('pointermove', move, true);
                window.addEventListener('pointerup', end, true);
                window.addEventListener('pointercancel', end, true);
            });
            grip.addEventListener('keydown', (event) => {
                if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
                event.preventDefault();
                resizeColumn(index, appliedWidths, event.key === 'ArrowRight' ? 16 : -16);
                save();
            });
        });
    });
})();

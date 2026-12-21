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
        const minimums = (table.dataset.minWidths || '').split(',').map(Number);
        const fillWeights = table.dataset.fillWeights
            ? table.dataset.fillWeights.split(',').map((value) => Math.max(0, Number(value) || 0))
            : [];
        const totalFillWeight = fillWeights.reduce((sum, weight) => sum + weight, 0);
        const hasFlexibleFill = fillWeights.length === headers.length && totalFillWeight > 0;
        const key = table.dataset.resizeKey;
        let saved = null;
        try {
            saved = JSON.parse(localStorage.getItem(key));
        } catch {
            /* Storage may be unavailable. */
        }
        const widths = headers.map((header, index) => {
            const min = minimums[index] || 80;
            const measured = Math.max(min, Math.round(header.getBoundingClientRect().width));
            return Number.isFinite(saved?.[index])
                ? Math.max(min, Math.min(1200, saved[index]))
                : measured;
        });
        let appliedWidths = [...widths];
        const group = document.createElement('colgroup');
        widths.forEach(() => group.append(document.createElement('col')));
        let fillerColumn = null;
        if (table.hasAttribute('data-empty-filler')) {
            fillerColumn = document.createElement('col');
            group.append(fillerColumn);
            const fillerHeader = document.createElement('th');
            fillerHeader.className = 'mro-table-filler';
            fillerHeader.setAttribute('aria-hidden', 'true');
            table.tHead.rows[headerRow].append(fillerHeader);
            [...table.tBodies].forEach((body) => {
                [...body.rows].forEach((row) => {
                    if (row.cells.length === 1 && row.cells[0].colSpan >= headers.length) {
                        row.cells[0].colSpan = headers.length + 1;
                    } else {
                        const cell = row.insertCell();
                        cell.className = 'mro-table-filler';
                        cell.setAttribute('aria-hidden', 'true');
                    }
                });
            });
        }
        table.prepend(group);
        table.classList.add('is-resizable');
        const apply = () => {
            appliedWidths = [...widths];
            const contentWidth = widths.reduce((sum, width) => sum + width, 0);
            const availableWidth = table.parentElement?.clientWidth || 0;
            const freeWidth = Math.max(0, availableWidth - contentWidth);
            if (hasFlexibleFill && freeWidth > 0) {
                appliedWidths = widths.map(
                    (width, index) => width + (freeWidth * fillWeights[index]) / totalFillWeight
                );
            }
            appliedWidths.forEach((width, index) => {
                const column = group.children[index];
                column.style.width = `${width}px`;
            });
            const fillerWidth = fillerColumn
                ? Math.max(0, Math.ceil(availableWidth - contentWidth))
                : 0;
            if (fillerColumn) fillerColumn.style.width = `${fillerWidth}px`;
            const tableWidth = fillerColumn
                ? contentWidth + fillerWidth
                : hasFlexibleFill
                  ? Math.max(contentWidth, availableWidth)
                  : contentWidth;
            table.style.width = `${tableWidth}px`;
            if (table.classList.contains('mro-repair-table')) {
                const firstColumnWidth =
                    headers[0]?.getBoundingClientRect().width || appliedWidths[0];
                table.style.setProperty('--mro-repair-first-width', `${firstColumnWidth}px`);
            }
        };
        const save = () => {
            try {
                localStorage.setItem(key, JSON.stringify(widths));
            } catch {
                /* Widths remain until navigation. */
            }
        };
        const resizeColumn = (index, targetWidth, startWidth, startBaseWidth, startFreeWidth) => {
            const minimum = minimums[index] || 80;
            const boundedWidth = Math.max(minimum, Math.min(1200, targetWidth));
            const fillShare = hasFlexibleFill ? fillWeights[index] / totalFillWeight : 0;
            const widthDelta = boundedWidth - startWidth;
            let baseDelta = widthDelta;
            if (fillShare > 0 && widthDelta < startFreeWidth * (1 - fillShare)) {
                baseDelta = widthDelta / (1 - fillShare);
            } else if (fillShare > 0 && startFreeWidth > 0) {
                baseDelta = startFreeWidth + widthDelta - startFreeWidth * (1 - fillShare);
            }
            widths[index] = Math.max(minimum, Math.min(1200, startBaseWidth + baseDelta));
            apply();
        };
        apply();
        if (window.ResizeObserver) {
            const tableLayoutObserver = new ResizeObserver(() => {
                syncScrollbarHeaderHeight();
                if (fillerColumn || hasFlexibleFill) apply();
            });
            if (tableWrap && tableHead) tableLayoutObserver.observe(tableHead);
            if ((fillerColumn || hasFlexibleFill) && table.parentElement) {
                tableLayoutObserver.observe(table.parentElement);
            }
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
                event.preventDefault();
                const startX = event.clientX;
                const startWidth = appliedWidths[index];
                const startBaseWidth = widths[index];
                const startFreeWidth = Math.max(
                    0,
                    (table.parentElement?.clientWidth || 0) -
                        widths.reduce((sum, width) => sum + width, 0)
                );
                grip.setPointerCapture(event.pointerId);
                document.body.classList.add('mro-table-resizing');
                const move = (current) => {
                    resizeColumn(
                        index,
                        startWidth + current.clientX - startX,
                        startWidth,
                        startBaseWidth,
                        startFreeWidth
                    );
                };
                const end = () => {
                    grip.removeEventListener('pointermove', move);
                    grip.removeEventListener('pointerup', end);
                    grip.removeEventListener('pointercancel', end);
                    document.body.classList.remove('mro-table-resizing');
                    save();
                };
                grip.addEventListener('pointermove', move);
                grip.addEventListener('pointerup', end);
                grip.addEventListener('pointercancel', end);
            });
            grip.addEventListener('keydown', (event) => {
                if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
                event.preventDefault();
                const startWidth = appliedWidths[index];
                const startFreeWidth = Math.max(
                    0,
                    (table.parentElement?.clientWidth || 0) -
                        widths.reduce((sum, width) => sum + width, 0)
                );
                resizeColumn(
                    index,
                    startWidth + (event.key === 'ArrowRight' ? 16 : -16),
                    startWidth,
                    widths[index],
                    startFreeWidth
                );
                save();
            });
        });
    });
})();

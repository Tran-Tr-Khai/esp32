(() => {
    const points = [...document.querySelectorAll('[data-pm-chart-point]')];
    if (!points.length) return;

    const tooltip = document.createElement('div');
    tooltip.id = 'pm-chart-tooltip';
    tooltip.className = 'pm-chart-tooltip';
    tooltip.setAttribute('role', 'tooltip');
    tooltip.hidden = true;
    document.body.append(tooltip);

    const translate = (text) => window.AppI18n?.t(text) || text;
    let activePoint = null;

    const position = (point, event) => {
        const edge = 8;
        const gap = 12;
        const bounds = tooltip.getBoundingClientRect();
        let left;
        let top;

        if (event && event.pointerType !== 'touch') {
            left = event.clientX + gap;
            top = event.clientY + gap;
            if (left + bounds.width > window.innerWidth - edge)
                left = event.clientX - bounds.width - gap;
            if (top + bounds.height > window.innerHeight - edge)
                top = event.clientY - bounds.height - gap;
        } else {
            const anchor = point.getBoundingClientRect();
            left = anchor.left + anchor.width / 2 - bounds.width / 2;
            top = anchor.top + anchor.height / 2 - bounds.height / 2;
        }

        tooltip.style.left = `${Math.max(edge, Math.min(left, window.innerWidth - bounds.width - edge))}px`;
        tooltip.style.top = `${Math.max(edge, Math.min(top, window.innerHeight - bounds.height - edge))}px`;
    };

    const update = (point, event) => {
        const month = point.dataset.monthLabel || '';
        const total = point.dataset.total || '0';
        const statuses = [
            {
                code: 'not-due',
                icon: '◷',
                label: translate('Chưa tới hạn'),
                value: point.dataset.notYetDue || '0'
            },
            {
                code: 'completed',
                icon: '✓',
                label: translate('Đã làm'),
                value: point.dataset.completed || '0'
            },
            {
                code: 'not-done',
                icon: '!',
                label: translate('Chưa làm'),
                value: point.dataset.notDone || '0'
            }
        ];

        tooltip.replaceChildren();
        const heading = document.createElement('strong');
        heading.textContent = month;
        tooltip.append(heading);

        const addRow = (label, value, statusCode, icon) => {
            const row = document.createElement('div');
            row.className = `pm-chart-tooltip-row${statusCode ? ` pm-chart-tooltip-${statusCode}` : ''}`;
            const description = document.createElement('span');
            if (icon) {
                const marker = document.createElement('i');
                marker.setAttribute('aria-hidden', 'true');
                marker.textContent = icon;
                description.append(marker);
            }
            description.append(document.createTextNode(label));
            const count = document.createElement('b');
            count.textContent = value;
            row.append(description, count);
            tooltip.append(row);
        };

        addRow(translate('Tổng lượt PM'), total);
        statuses.forEach((status) => addRow(status.label, status.value, status.code, status.icon));

        point.setAttribute(
            'aria-label',
            `${month}: ${total} ${translate('lượt PM')}, ${statuses
                .map((status) => `${status.value} ${status.label.toLowerCase()}`)
                .join(', ')}`
        );
        activePoint = point;
        tooltip.hidden = false;
        position(point, event);
    };

    const hide = () => {
        activePoint = null;
        tooltip.hidden = true;
    };

    points.forEach((point) => {
        point.tabIndex = 0;
        point.setAttribute('role', 'img');
        point.setAttribute('aria-describedby', tooltip.id);
        point.addEventListener('pointerenter', (event) => update(point, event));
        point.addEventListener('pointermove', (event) => {
            if (activePoint === point) position(point, event);
        });
        point.addEventListener('pointerleave', () => {
            if (document.activeElement === point) update(point);
            else hide();
        });
        point.addEventListener('focus', () => update(point));
        point.addEventListener('blur', () => {
            if (!point.matches(':hover')) hide();
        });
    });

    window.addEventListener('resize', () => {
        if (activePoint) position(activePoint);
    });
    window.addEventListener('app-language-change', () => {
        if (activePoint) update(activePoint);
    });
})();

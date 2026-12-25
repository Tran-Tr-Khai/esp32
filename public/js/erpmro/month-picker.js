(() => {
    let pickerIndex = 0;

    const language = () => window.AppI18n?.getLanguage?.() || document.documentElement.lang || 'vi';
    const monthLabels = () => {
        const currentLanguage = language();
        const shortFormatter = new Intl.DateTimeFormat(currentLanguage, {
            month: 'short',
            timeZone: 'UTC'
        });
        const fullFormatter = new Intl.DateTimeFormat(currentLanguage, {
            month: 'long',
            timeZone: 'UTC'
        });
        const dates = Array.from({ length: 12 }, (_, index) => new Date(Date.UTC(2020, index, 1)));
        return {
            short: currentLanguage.toLowerCase().startsWith('vi')
                ? dates.map((_, index) => `Thg ${index + 1}`)
                : dates.map((date) => shortFormatter.format(date)),
            full: dates.map((date) => fullFormatter.format(date))
        };
    };

    document.querySelectorAll('[data-month-picker]').forEach((root) => {
        const input = root.querySelector('[data-month-picker-input]');
        const trigger = root.querySelector('[data-month-picker-trigger]');
        const valueLabel = root.querySelector('[data-month-picker-label]');
        if (!input || !trigger || !valueLabel) return;

        const pickerId = `mro-month-picker-${++pickerIndex}`;
        const popover = document.createElement('div');
        popover.className = 'mro-month-popover';
        popover.id = pickerId;
        popover.hidden = true;
        popover.setAttribute('role', 'dialog');
        popover.setAttribute('data-i18n-skip', '');
        trigger.setAttribute('aria-controls', pickerId);
        root.append(popover);

        const yearBar = document.createElement('div');
        yearBar.className = 'mro-month-picker-year';

        const previousYear = document.createElement('button');
        previousYear.type = 'button';
        previousYear.textContent = '‹';

        const yearLabel = document.createElement('strong');
        yearLabel.setAttribute('aria-live', 'polite');

        const nextYear = document.createElement('button');
        nextYear.type = 'button';
        nextYear.textContent = '›';
        yearBar.append(previousYear, yearLabel, nextYear);

        const monthGrid = document.createElement('div');
        monthGrid.className = 'mro-month-picker-grid';
        monthGrid.setAttribute('role', 'group');
        const monthButtons = Array.from({ length: 12 }, (_, index) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.month = String(index + 1).padStart(2, '0');
            monthGrid.append(button);
            return button;
        });
        popover.append(yearBar, monthGrid);

        const initialLabel = trigger.getAttribute('aria-label') || 'Chọn tháng';
        let activeYear = Number(input.value.slice(0, 4)) || new Date().getFullYear();

        const render = () => {
            const currentLanguage = language();
            const english = currentLanguage.toLowerCase().startsWith('en');
            const selectedYear = Number(input.value.slice(0, 4));
            const selectedMonth = input.value.slice(5, 7);
            const names = monthLabels();
            yearLabel.textContent = String(activeYear);
            previousYear.setAttribute('aria-label', english ? 'Previous year' : 'Năm trước');
            nextYear.setAttribute('aria-label', english ? 'Next year' : 'Năm sau');
            popover.setAttribute('aria-label', english ? 'Choose a month' : 'Chọn tháng');

            monthButtons.forEach((button, index) => {
                const month = String(index + 1).padStart(2, '0');
                const selected = selectedYear === activeYear && selectedMonth === month;
                button.textContent = names.short[index];
                button.setAttribute('aria-label', `${names.full[index]} ${activeYear}`);
                button.setAttribute('aria-pressed', String(selected));
                button.classList.toggle('is-selected', selected);
            });

            valueLabel.textContent = input.value
                ? `${input.value.slice(5, 7)}/${input.value.slice(0, 4)}`
                : '';
            trigger.setAttribute('aria-label', `${initialLabel}: ${valueLabel.textContent}`);
        };

        const close = (restoreFocus = false) => {
            popover.hidden = true;
            trigger.setAttribute('aria-expanded', 'false');
            if (restoreFocus) trigger.focus();
        };

        const positionPopover = () => {
            const anchor = trigger.getBoundingClientRect();
            const bounds = popover.getBoundingClientRect();
            const edge = 8;
            const gap = 4;
            const left = Math.max(
                edge,
                Math.min(anchor.left, window.innerWidth - bounds.width - edge)
            );
            const below = window.innerHeight - anchor.bottom - gap - edge;
            const above = anchor.top - gap - edge;
            const preferredTop =
                below >= bounds.height || below >= above
                    ? anchor.bottom + gap
                    : anchor.top - bounds.height - gap;
            const top = Math.max(
                edge,
                Math.min(preferredTop, window.innerHeight - bounds.height - edge)
            );
            popover.style.left = `${left}px`;
            popover.style.top = `${top}px`;
        };

        const open = () => {
            activeYear = Number(input.value.slice(0, 4)) || new Date().getFullYear();
            render();
            popover.hidden = false;
            trigger.setAttribute('aria-expanded', 'true');
            positionPopover();
            monthButtons.find((button) => button.getAttribute('aria-pressed') === 'true')?.focus();
        };

        trigger.addEventListener('click', () => {
            if (popover.hidden) open();
            else close();
        });

        previousYear.addEventListener('click', () => {
            activeYear -= 1;
            render();
        });
        nextYear.addEventListener('click', () => {
            activeYear += 1;
            render();
        });

        monthButtons.forEach((button) => {
            button.addEventListener('click', () => {
                input.value = `${activeYear}-${button.dataset.month}`;
                render();
                input.dispatchEvent(new Event('input', { bubbles: true }));
                input.dispatchEvent(new Event('change', { bubbles: true }));
                close(true);
            });
        });

        document.addEventListener('pointerdown', (event) => {
            if (!popover.hidden && !root.contains(event.target)) close();
        });
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && !popover.hidden) {
                event.preventDefault();
                close(true);
            }
        });
        window.addEventListener('resize', () => {
            if (!popover.hidden) positionPopover();
        });
        document.addEventListener(
            'scroll',
            () => {
                if (!popover.hidden) positionPopover();
            },
            true
        );
        window.addEventListener('app-language-change', render);
        render();
    });
})();

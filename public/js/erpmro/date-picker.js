(() => {
    let pickerIndex = 0;

    const language = () => window.AppI18n?.getLanguage?.() || document.documentElement.lang || 'vi';
    const parseDate = (value) => {
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
        return match
            ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
            : null;
    };
    const dateKey = (date) => {
        const year = date.getUTCFullYear();
        const month = String(date.getUTCMonth() + 1).padStart(2, '0');
        const day = String(date.getUTCDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    };
    const todayKey = () => {
        const now = new Date();
        return dateKey(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
    };

    document.querySelectorAll('[data-date-picker]').forEach((root) => {
        const input = root.querySelector('[data-date-picker-input]');
        const trigger = root.querySelector('[data-date-picker-trigger]');
        const valueLabel = root.querySelector('[data-date-picker-label]');
        if (!input || !trigger || !valueLabel) return;

        const pickerId = `mro-date-picker-${++pickerIndex}`;
        const popover = document.createElement('div');
        popover.className = 'mro-date-popover';
        popover.id = pickerId;
        popover.hidden = true;
        popover.setAttribute('role', 'dialog');
        popover.setAttribute('data-i18n-skip', '');
        trigger.setAttribute('aria-controls', pickerId);
        root.append(popover);

        const header = document.createElement('div');
        header.className = 'mro-date-picker-header';
        const previousMonth = document.createElement('button');
        previousMonth.type = 'button';
        previousMonth.textContent = '‹';
        const monthLabel = document.createElement('strong');
        monthLabel.setAttribute('aria-live', 'polite');
        const nextMonth = document.createElement('button');
        nextMonth.type = 'button';
        nextMonth.textContent = '›';
        header.append(previousMonth, monthLabel, nextMonth);

        const calendar = document.createElement('div');
        calendar.className = 'mro-date-picker-calendar';
        calendar.setAttribute('role', 'group');
        const weekdays = document.createElement('div');
        weekdays.className = 'mro-date-picker-weekdays';
        const days = document.createElement('div');
        days.className = 'mro-date-picker-days';
        calendar.append(weekdays, days);

        const footer = document.createElement('div');
        footer.className = 'mro-date-picker-footer';
        const clearButton = document.createElement('button');
        clearButton.type = 'button';
        const todayButton = document.createElement('button');
        todayButton.type = 'button';
        footer.append(clearButton, todayButton);
        popover.append(header, calendar, footer);

        let activeDate = parseDate(input.value) || parseDate(todayKey());
        let dayButtons = [];

        const localeInfo = () => {
            const currentLanguage = language();
            const english = currentLanguage.toLowerCase().startsWith('en');
            const firstDay = english ? 0 : 1;
            const base = firstDay === 0 ? 3 : 4;
            const weekdayFormatter = new Intl.DateTimeFormat(currentLanguage, {
                weekday: 'short',
                timeZone: 'UTC'
            });
            const weekdayLabels = Array.from({ length: 7 }, (_, index) =>
                weekdayFormatter.format(new Date(Date.UTC(2021, 0, base + index)))
            );
            return { currentLanguage, english, firstDay, weekdayLabels };
        };

        const formatValue = (value, english) => {
            const date = parseDate(value);
            if (!date) return english ? 'mm/dd/yyyy' : 'dd/mm/yyyy';
            const month = String(date.getUTCMonth() + 1).padStart(2, '0');
            const day = String(date.getUTCDate()).padStart(2, '0');
            const year = date.getUTCFullYear();
            return english ? `${month}/${day}/${year}` : `${day}/${month}/${year}`;
        };

        const render = () => {
            const { currentLanguage, english, firstDay, weekdayLabels } = localeInfo();
            const selectedDate = parseDate(input.value);
            const selectedKey = selectedDate ? dateKey(selectedDate) : '';
            const activeYear = activeDate.getUTCFullYear();
            const activeMonth = activeDate.getUTCMonth();
            const firstOfMonth = new Date(Date.UTC(activeYear, activeMonth, 1));
            const offset = (firstOfMonth.getUTCDay() - firstDay + 7) % 7;
            const gridStart = new Date(Date.UTC(activeYear, activeMonth, 1 - offset));
            const monthFormatter = new Intl.DateTimeFormat(currentLanguage, {
                month: 'long',
                year: 'numeric',
                timeZone: 'UTC'
            });
            const dayFormatter = new Intl.DateTimeFormat(currentLanguage, {
                dateStyle: 'full',
                timeZone: 'UTC'
            });

            monthLabel.textContent = monthFormatter.format(firstOfMonth);
            previousMonth.setAttribute('aria-label', english ? 'Previous month' : 'Tháng trước');
            nextMonth.setAttribute('aria-label', english ? 'Next month' : 'Tháng sau');
            clearButton.textContent = english ? 'Clear' : 'Xóa';
            todayButton.textContent = english ? 'Today' : 'Hôm nay';
            popover.setAttribute('aria-label', english ? 'Choose a date' : 'Chọn ngày');
            weekdays.replaceChildren();
            weekdayLabels.forEach((label) => {
                const weekday = document.createElement('span');
                weekday.textContent = label;
                weekdays.append(weekday);
            });

            days.replaceChildren();
            dayButtons = Array.from({ length: 42 }, (_, index) => {
                const date = new Date(gridStart);
                date.setUTCDate(gridStart.getUTCDate() + index);
                const key = dateKey(date);
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'mro-date-day';
                button.dataset.date = key;
                button.textContent = String(date.getUTCDate());
                button.setAttribute('aria-label', dayFormatter.format(date));
                button.setAttribute('aria-pressed', String(key === selectedKey));
                if (date.getUTCMonth() !== activeMonth) button.classList.add('is-outside');
                if (key === selectedKey) button.classList.add('is-selected');
                if (key === todayKey()) button.classList.add('is-today');
                days.append(button);
                return button;
            });

            valueLabel.textContent = formatValue(input.value, english);
            trigger.setAttribute('aria-label', `${trigger.dataset.baseLabel}: ${valueLabel.textContent}`);
        };

        trigger.dataset.baseLabel = trigger.getAttribute('aria-label') || 'Chọn ngày';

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
            activeDate = parseDate(input.value) || parseDate(todayKey());
            render();
            popover.hidden = false;
            trigger.setAttribute('aria-expanded', 'true');
            positionPopover();
            const selected = dayButtons.find(
                (button) => button.dataset.date === (input.value || todayKey())
            );
            (selected || dayButtons.find((button) => !button.classList.contains('is-outside')))?.focus();
        };

        const setValue = (value) => {
            input.value = value;
            activeDate = parseDate(value) || parseDate(todayKey());
            render();
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
            close(true);
        };

        trigger.addEventListener('click', () => {
            if (popover.hidden) open();
            else close();
        });

        previousMonth.addEventListener('click', () => {
            activeDate = new Date(
                Date.UTC(activeDate.getUTCFullYear(), activeDate.getUTCMonth() - 1, 1)
            );
            render();
        });
        nextMonth.addEventListener('click', () => {
            activeDate = new Date(
                Date.UTC(activeDate.getUTCFullYear(), activeDate.getUTCMonth() + 1, 1)
            );
            render();
        });
        days.addEventListener('click', (event) => {
            const button = event.target.closest('[data-date]');
            if (button) setValue(button.dataset.date);
        });
        clearButton.addEventListener('click', () => setValue(''));
        todayButton.addEventListener('click', () => setValue(todayKey()));

        popover.addEventListener('keydown', (event) => {
            if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
            const current = event.target.closest('[data-date]');
            if (!current) return;
            event.preventDefault();
            const date = parseDate(current.dataset.date);
            const delta =
                event.key === 'ArrowLeft'
                    ? -1
                    : event.key === 'ArrowRight'
                      ? 1
                      : event.key === 'ArrowUp'
                        ? -7
                        : 7;
            date.setUTCDate(date.getUTCDate() + delta);
            activeDate = date;
            render();
            dayButtons.find((button) => button.dataset.date === dateKey(date))?.focus();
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

(() => {
    const widgets = document.querySelectorAll('[data-mro-autocomplete]');
    if (!widgets.length) return;

    for (const [widgetIndex, widget] of [...widgets].entries()) {
        const input = widget.querySelector('input');
        const list = widget.querySelector('[role="listbox"]');
        const options = [...widget.querySelectorAll('[role="option"]')];
        if (!input || !list || !options.length) continue;
        const minQueryLength = Math.max(1, Number(widget.dataset.minQueryLength) || 2);

        const idBase = list.id || `mro-filter-suggestions-${widgetIndex + 1}`;
        if (!list.id) list.id = idBase;
        if (!input.hasAttribute('aria-controls')) input.setAttribute('aria-controls', idBase);
        options.forEach((option, index) => {
            if (!option.id) option.id = `${idBase}-option-${index + 1}`;
        });

        let activeIndex = -1;

        const visibleOptions = () => options.filter((option) => !option.hidden);

        const close = () => {
            list.hidden = true;
            activeIndex = -1;
            input.setAttribute('aria-expanded', 'false');
            input.removeAttribute('aria-activedescendant');
            for (const option of options) {
                option.setAttribute('aria-selected', 'false');
            }
        };

        const showMatches = () => {
            delete input.dataset.selectedOptionId;
            const query = input.value.trim().toLocaleLowerCase('vi');
            activeIndex = -1;
            const matches =
                query.length >= minQueryLength
                    ? options
                          .filter((option) => {
                              const value = option.dataset.value.toLocaleLowerCase('vi');
                              return (
                                  value.includes(query) ||
                                  value
                                      .split(/[\s\-_.:,;()]+/)
                                      .some((word) => word.startsWith(query))
                              );
                          })
                    : [];
            const matchedOptions = new Set(matches);
            for (const option of options) {
                option.hidden = !matchedOptions.has(option);
                option.setAttribute('aria-selected', 'false');
            }
            const hasMatches = visibleOptions().length > 0;
            list.hidden = !hasMatches;
            input.setAttribute('aria-expanded', String(hasMatches));
            input.removeAttribute('aria-activedescendant');
        };

        const activate = (index) => {
            const matches = visibleOptions();
            if (!matches.length) return;
            activeIndex = (index + matches.length) % matches.length;
            for (const [optionIndex, option] of matches.entries()) {
                const isActive = optionIndex === activeIndex;
                option.setAttribute('aria-selected', String(isActive));
                if (isActive) {
                    input.setAttribute('aria-activedescendant', option.id);
                    option.scrollIntoView({ block: 'nearest' });
                }
            }
        };

        const choose = (option) => {
            input.value = option.dataset.value;
            input.dataset.selectedOptionId = option.dataset.optionId || '';
            close();
            input.focus();
            input.setSelectionRange(input.value.length, input.value.length);
            input.dispatchEvent(new Event('change', { bubbles: true }));
        };

        input.addEventListener('input', showMatches);
        input.addEventListener('focus', () => {
            if (!Object.hasOwn(input.dataset, 'selectedOptionId')) showMatches();
        });
        input.addEventListener('blur', () => {
            window.setTimeout(() => {
                if (!widget.contains(document.activeElement)) close();
            }, 0);
        });
        input.addEventListener('keydown', (event) => {
            if (event.key === 'ArrowDown' && !list.hidden) {
                event.preventDefault();
                activate(activeIndex + 1);
            } else if (event.key === 'ArrowUp' && !list.hidden) {
                event.preventDefault();
                activate(activeIndex < 0 ? visibleOptions().length - 1 : activeIndex - 1);
            } else if (event.key === 'Enter' && !list.hidden && activeIndex >= 0) {
                event.preventDefault();
                choose(visibleOptions()[activeIndex]);
            } else if (event.key === 'Escape' && !list.hidden) {
                event.preventDefault();
                close();
            }
        });

        list.addEventListener('click', (event) => {
            const option = event.target.closest('[role="option"]');
            if (option && list.contains(option)) choose(option);
        });

        document.addEventListener('click', (event) => {
            if (!widget.contains(event.target)) close();
        });
    }
})();

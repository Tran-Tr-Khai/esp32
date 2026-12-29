(() => {
    const pendingSelectSubmits = new WeakMap();
    const selectSubmitDelay = 250;
    const submitOnChange = [
        'select',
        'input[type="checkbox"]',
        'input[type="radio"]',
        'input[type="date"]',
        'input[type="month"]',
        '[data-month-picker-input]',
        '[data-date-picker-input]'
    ].join(', ');

    document.addEventListener('change', (event) => {
        const control = event.target;
        if (!(control instanceof Element) || !control.matches(submitOnChange)) return;
        const form = control.closest('form[data-filter-auto-submit]');
        if (!form) return;
        const pendingSubmit = pendingSelectSubmits.get(form);
        if (pendingSubmit) clearTimeout(pendingSubmit);
        pendingSelectSubmits.delete(form);
        if (control instanceof HTMLSelectElement) {
            pendingSelectSubmits.set(
                form,
                window.setTimeout(() => {
                    pendingSelectSubmits.delete(form);
                    form.requestSubmit();
                }, selectSubmitDelay)
            );
            return;
        }
        form.requestSubmit();
    });

    document.addEventListener('submit', (event) => {
        const form = event.target;
        if (!(form instanceof HTMLFormElement)) return;
        const pendingSubmit = pendingSelectSubmits.get(form);
        if (!pendingSubmit) return;
        clearTimeout(pendingSubmit);
        pendingSelectSubmits.delete(form);
    });

    document.addEventListener('keydown', (event) => {
        const control = event.target;
        if (
            event.key !== 'Enter' ||
            event.defaultPrevented ||
            !(control instanceof HTMLInputElement) ||
            control.type !== 'search'
        ) {
            return;
        }

        const form = control.closest('form[data-filter-auto-submit]');
        if (!form) return;
        event.preventDefault();
        form.requestSubmit();
    });
})();

(() => {
    const filters = document.querySelector('[data-fleet-filters]');
    if (!filters) return;

    filters.addEventListener('change', (event) => {
        if (event.target.matches('select, [data-month-picker-input]')) filters.requestSubmit();
    });

    document.addEventListener('click', (event) => {
        const scope = event.target.closest('[data-fleet-site][data-fleet-area]');
        if (scope) {
            const site = filters.elements.namedItem('site');
            const area = filters.elements.namedItem('area');
            const sameSite = site.value === scope.dataset.fleetSite;
            const sameArea = area.value === scope.dataset.fleetArea;

            if (scope.dataset.fleetArea === 'all' && sameSite) {
                site.value = 'all';
                area.value = 'all';
            } else if (sameSite && sameArea) {
                area.value = 'all';
            } else {
                site.value = scope.dataset.fleetSite;
                area.value = scope.dataset.fleetArea;
            }
            filters.requestSubmit();
            return;
        }

        const trendModeButton = event.target.closest('[data-fleet-trend-mode]');
        if (trendModeButton) {
            const trendPanel = trendModeButton.closest('.mro-fleet-trend-panel');
            if (!trendPanel) return;

            trendPanel.dataset.trendMode = trendModeButton.dataset.fleetTrendMode;
            const trendInput = filters.elements.namedItem('trend');
            if (trendInput) trendInput.value = trendPanel.dataset.trendMode;
            trendPanel.querySelectorAll('[data-fleet-trend-mode]').forEach((button) => {
                button.setAttribute('aria-pressed', String(button === trendModeButton));
            });
            return;
        }

        const month = event.target.closest('[data-fleet-month]');
        if (!month) return;
        const monthInput = filters.elements.namedItem('month');
        monthInput.value =
            month.getAttribute('aria-pressed') === 'true' ? '' : month.dataset.fleetMonth;
        filters.requestSubmit();
    });
})();

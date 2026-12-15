(() => {
    // Detail links pass ?highlight=<key>; target rows opt in with the same key.
    const highlightKey = new URLSearchParams(window.location.search).get('highlight');
    if (!highlightKey) return;

    const row = [...document.querySelectorAll('[data-row-highlight-key]')].find(
        (element) => element.dataset.rowHighlightKey === highlightKey
    );
    if (!row) return;

    row.classList.add('is-navigation-highlighted');
    row.scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        block: 'center',
        inline: 'nearest'
    });
})();

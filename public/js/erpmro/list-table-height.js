(() => {
    const tables = document.querySelectorAll(
        '.mro-assets-table-wrap, .mro-history-table-wrap, .mro-parts-table-wrap, .mro-repair-table-wrap, .mro-documents-table-wrap'
    );
    if (!tables.length) return;

    const fit = () => {
        const pager = document.querySelector('.mro-pagination');
        const pagerSpace = pager ? pager.getBoundingClientRect().height + 12 : 0;
        for (const table of tables) {
            const top = Math.max(0, table.getBoundingClientRect().top);
            const available = Math.max(240, window.innerHeight - top - pagerSpace - 20);
            table.style.setProperty('--mro-list-table-height', `${available}px`);
        }
    };

    fit();
    window.addEventListener('resize', fit, { passive: true });
})();

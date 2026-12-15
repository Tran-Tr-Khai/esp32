(() => {
    const key = 'erpmro.sidebar.collapsed';
    let collapsed = false;
    try {
        collapsed = localStorage.getItem(key) === 'true';
    } catch {
        /* Storage may be disabled. */
    }
    document.documentElement.classList.toggle('erpmro-sidebar-collapsed', collapsed);

    document.addEventListener('DOMContentLoaded', () => {
        const button = document.querySelector('.erpmro-app-toggle');
        if (!button) return;
        const update = () => {
            const label = collapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng';
            button.setAttribute('aria-label', label);
            button.setAttribute('title', label);
            button.setAttribute('aria-expanded', String(!collapsed));
            document.documentElement.classList.toggle('erpmro-sidebar-collapsed', collapsed);
        };
        update();
        button.addEventListener('click', () => {
            collapsed = !collapsed;
            try {
                localStorage.setItem(key, String(collapsed));
            } catch {
                /* Keep working for this page. */
            }
            update();
        });
    });
})();

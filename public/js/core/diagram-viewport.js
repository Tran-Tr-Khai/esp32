/**
 * Keeps a diagram at its initial CSS width so browser page zoom scales the
 * drawing itself, then mirrors horizontal scrolling in a sticky card scrollbar.
 * Optionally resizes content to the newly available width after the app sidebar
 * changes its desktop rail state.
 */
export function setupDiagramViewport({
    wrapper,
    content,
    scrollbar,
    spacer,
    minWidth = 0,
    resizeContentOnSidebarToggle = false
}) {
    if (!wrapper || !content || !scrollbar || !spacer) return () => {};

    const initialWidth = Math.max(wrapper.clientWidth, Number(minWidth) || 0);
    if (initialWidth > 0) {
        content.style.width = `${initialWidth}px`;
        content.style.maxWidth = 'none';
        content.style.marginInline = 'auto';
    }

    const syncFromDiagram = () => {
        if (Math.abs(scrollbar.scrollLeft - wrapper.scrollLeft) > 1) {
            scrollbar.scrollLeft = wrapper.scrollLeft;
        }
    };

    const syncFromScrollbar = () => {
        if (!scrollbar.hidden && Math.abs(wrapper.scrollLeft - scrollbar.scrollLeft) > 1) {
            wrapper.scrollLeft = scrollbar.scrollLeft;
        }
    };

    const updateScrollbar = () => {
        const scrollWidth = wrapper.scrollWidth;
        spacer.style.width = `${scrollWidth}px`;
        scrollbar.hidden = scrollWidth <= wrapper.clientWidth + 1;
        syncFromDiagram();
    };

    wrapper.addEventListener('scroll', syncFromDiagram, { passive: true });
    scrollbar.addEventListener('scroll', syncFromScrollbar, { passive: true });

    const resizeObserver = new ResizeObserver(updateScrollbar);
    resizeObserver.observe(wrapper);
    resizeObserver.observe(content);
    updateScrollbar();

    const appWrapper = resizeContentOnSidebarToggle ? wrapper.closest('.wrapper') : null;
    let wasSidebarCollapsed = appWrapper?.classList.contains('sidebar-rail-collapsed') ?? false;
    let sidebarResizeTimer = 0;
    const resizeContentToAvailableWidth = () => {
        const width = Math.max(wrapper.clientWidth, Number(minWidth) || 0);
        if (width <= 0) return;

        content.style.width = `${width}px`;
        content.style.maxWidth = 'none';
        content.style.marginInline = 'auto';
        updateScrollbar();
    };
    const sidebarObserver = appWrapper
        ? new MutationObserver(() => {
              const isSidebarCollapsed = appWrapper.classList.contains('sidebar-rail-collapsed');
              if (isSidebarCollapsed === wasSidebarCollapsed) return;

              wasSidebarCollapsed = isSidebarCollapsed;
              window.clearTimeout(sidebarResizeTimer);
              sidebarResizeTimer = window.setTimeout(resizeContentToAvailableWidth, 300);
          })
        : null;
    const onSidebarLayoutTransitionEnd = (event) => {
        if (event.target !== appWrapper || event.propertyName !== 'grid-template-columns') return;

        window.clearTimeout(sidebarResizeTimer);
        resizeContentToAvailableWidth();
    };

    appWrapper?.addEventListener('transitionend', onSidebarLayoutTransitionEnd);
    sidebarObserver?.observe(appWrapper, { attributes: true, attributeFilter: ['class'] });

    return () => {
        window.clearTimeout(sidebarResizeTimer);
        appWrapper?.removeEventListener('transitionend', onSidebarLayoutTransitionEnd);
        wrapper.removeEventListener('scroll', syncFromDiagram);
        scrollbar.removeEventListener('scroll', syncFromScrollbar);
        resizeObserver.disconnect();
        sidebarObserver?.disconnect();
    };
}

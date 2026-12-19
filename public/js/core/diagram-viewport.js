/**
 * Keeps a diagram at its initial CSS width so browser page zoom scales the
 * drawing itself, then mirrors horizontal scrolling in a sticky card scrollbar.
 * Optionally resizes content with the app sidebar's desktop rail transition.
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
        const spacerWidth = `${scrollWidth}px`;
        if (spacer.style.width !== spacerWidth) spacer.style.width = spacerWidth;

        const shouldHideScrollbar = scrollWidth <= wrapper.clientWidth + 1;
        if (scrollbar.hidden !== shouldHideScrollbar) scrollbar.hidden = shouldHideScrollbar;
        syncFromDiagram();
    };

    wrapper.addEventListener('scroll', syncFromDiagram, { passive: true });
    scrollbar.addEventListener('scroll', syncFromScrollbar, { passive: true });

    const appWrapper = resizeContentOnSidebarToggle ? wrapper.closest('.wrapper') : null;
    let wasSidebarCollapsed = appWrapper?.classList.contains('sidebar-rail-collapsed') ?? false;
    let sidebarResizeTimer = 0;
    let previewWidth = 0;

    // Scale the existing SVG layer during the slide, then redraw once at full resolution.
    const clearPreview = () => {
        window.clearTimeout(sidebarResizeTimer);
        previewWidth = 0;
        wrapper.style.aspectRatio = '';
        content.style.scale = '';
        content.style.transformOrigin = '';
        content.style.willChange = '';
        content.style.marginInline = 'auto';
    };

    const getSidebarTransitionDuration = () => {
        if (!appWrapper) return 0;

        const styles = window.getComputedStyle(appWrapper);
        const properties = styles.transitionProperty.split(',').map((value) => value.trim());
        const durations = styles.transitionDuration.split(',').map((value) => value.trim());
        const delays = styles.transitionDelay.split(',').map((value) => value.trim());
        const transitionIndex = properties.findIndex(
            (property) => property === 'grid-template-columns' || property === 'all'
        );
        if (transitionIndex < 0) return 0;

        const toMilliseconds = (value) => {
            const amount = Number.parseFloat(value) || 0;
            return value.endsWith('ms') ? amount : amount * 1000;
        };
        const duration = toMilliseconds(durations[transitionIndex % durations.length] || '0s');
        const delay = toMilliseconds(delays[transitionIndex % delays.length] || '0s');
        return duration + delay;
    };

    const finishSidebarResize = () => {
        if (!previewWidth) return;
        const width = Math.max(wrapper.clientWidth, minWidth);
        clearPreview();
        if (width > 0) content.style.width = width + 'px';
        updateScrollbar();
    };

    const resizeObserver = new ResizeObserver(() => {
        if (previewWidth) content.style.scale = String(Math.max(wrapper.clientWidth, minWidth) / previewWidth);
        else updateScrollbar();
    });
    resizeObserver.observe(wrapper);
    resizeObserver.observe(content);
    updateScrollbar();

    const sidebarObserver = appWrapper
        ? new MutationObserver(() => {
              const isSidebarCollapsed = appWrapper.classList.contains('sidebar-rail-collapsed');
              if (isSidebarCollapsed === wasSidebarCollapsed) return;

              wasSidebarCollapsed = isSidebarCollapsed;
              if (!previewWidth) {
                  previewWidth = content.clientWidth;
                  if (!previewWidth) return;
                  wrapper.style.aspectRatio = `${previewWidth} / ${content.clientHeight}`;
              }
              const duration = getSidebarTransitionDuration();
              if (!duration) return finishSidebarResize();

              content.style.marginInline = '0';
              content.style.transformOrigin = 'top left';
              content.style.willChange = 'transform';
              scrollbar.hidden = true;
              window.clearTimeout(sidebarResizeTimer);
              sidebarResizeTimer = window.setTimeout(finishSidebarResize, duration + 50);
          })
        : null;
    const onSidebarLayoutTransitionEnd = (event) => {
        if (event.target !== appWrapper || event.propertyName !== 'grid-template-columns') return;

        finishSidebarResize();
    };

    appWrapper?.addEventListener('transitionend', onSidebarLayoutTransitionEnd);
    sidebarObserver?.observe(appWrapper, { attributes: true, attributeFilter: ['class'] });

    return () => {
        if (previewWidth) clearPreview();
        appWrapper?.removeEventListener('transitionend', onSidebarLayoutTransitionEnd);
        wrapper.removeEventListener('scroll', syncFromDiagram);
        scrollbar.removeEventListener('scroll', syncFromScrollbar);
        resizeObserver.disconnect();
        sidebarObserver?.disconnect();
    };
}

import { setupDiagramViewport } from './diagram-viewport.js';

function startDiagramViewports() {
    const wrappers = Array.from(document.querySelectorAll('[data-diagram-viewport]'));
    if (wrappers.length === 0) return;

    const getScrollbar = (wrapper) =>
        Array.from(document.querySelectorAll('.diagram-sticky-scrollbar')).find(
            (scrollbar) => scrollbar.getAttribute('aria-controls') === wrapper.id
        );

    let cleanups = [];
    const activate = () => {
        cleanups = wrappers.map((wrapper) => {
            const content = wrapper.querySelector('[data-diagram-content], svg, img');
            const scrollbar = getScrollbar(wrapper);
            return setupDiagramViewport({
                wrapper,
                content,
                scrollbar,
                spacer: scrollbar?.firstElementChild,
                resizeContentOnSidebarToggle: true
            });
        });
    };
    const deactivate = () => {
        cleanups.forEach((cleanup) => cleanup());
        cleanups = [];
    };

    activate();
    window.addEventListener('pagehide', deactivate);
    window.addEventListener('pageshow', (event) => {
        if (event.persisted) activate();
    });
}

startDiagramViewports();

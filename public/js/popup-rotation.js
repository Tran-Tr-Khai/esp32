(function () {
    'use strict';

    const config = window.popupPreConfig || {};
    const pages = Array.isArray(config.pages) ? config.pages : [];
    const rotationMs = Number(config.rotationMs) || 60000;
    const autoRotateStorageKey = 'popup-pre-auto-rotate';
    const rotationNavigationStorageKey = 'popup-pre-rotation-navigation';
    const sidebar = document.getElementById('sidebar');
    const controls = document.getElementById('popup-pre-controls');
    const autoRotateButton = document.getElementById('popup-pre-auto-rotate');
    const progress = document.getElementById('popup-pre-rotation-progress');

    let autoRotateEnabled = sessionStorage.getItem(autoRotateStorageKey) === 'true';
    let rotationTimer = null;
    let progressFrame = null;
    let rotationStartedAt = 0;

    function isMobileSidebar() {
        return window.matchMedia('(max-width: 991.98px)').matches;
    }

    function isSidebarOpen() {
        if (!sidebar) {
            return false;
        }
        return isMobileSidebar()
            ? sidebar.classList.contains('collapsed')
            : !sidebar.classList.contains('collapsed');
    }

    function syncSidebarState(resizeCharts = true) {
        document.body.classList.toggle('popup-pre-sidebar-open', isSidebarOpen());
        if (resizeCharts) {
            queueChartResize();
        }
    }

    function closeSidebar() {
        if (!sidebar) {
            return;
        }

        sidebar.classList.toggle('collapsed', !isMobileSidebar());
        syncSidebarState();
    }

    function openSidebar() {
        if (!sidebar) {
            return;
        }

        sidebar.classList.toggle('collapsed', isMobileSidebar());
        syncSidebarState();
    }

    function queueChartResize() {
        [0, 180, 380].forEach((delay) => {
            window.setTimeout(() => window.dispatchEvent(new Event('resize')), delay);
        });
    }

    function getNextPopupPath() {
        if (pages.length < 2) {
            return null;
        }

        const currentIndex = pages.findIndex((page) => page.path === window.location.pathname);
        const nextIndex = currentIndex >= 0 ? (currentIndex + 1) % pages.length : 0;
        return pages[nextIndex].path;
    }

    function stopProgress() {
        if (progressFrame) {
            cancelAnimationFrame(progressFrame);
            progressFrame = null;
        }
        progress?.style.setProperty('--popup-pre-rotation-progress', '0');
    }

    function updateProgress() {
        if (!autoRotateEnabled) {
            stopProgress();
            return;
        }

        const elapsed = Date.now() - rotationStartedAt;
        const ratio = Math.min(elapsed / rotationMs, 1);
        progress?.style.setProperty('--popup-pre-rotation-progress', String(ratio));
        progressFrame = requestAnimationFrame(updateProgress);
    }

    function scheduleRotation() {
        window.clearTimeout(rotationTimer);
        stopProgress();

        const nextPath = getNextPopupPath();
        if (!autoRotateEnabled || !nextPath || isSidebarOpen()) {
            return;
        }

        rotationStartedAt = Date.now();
        updateProgress();
        rotationTimer = window.setTimeout(() => {
            sessionStorage.setItem(rotationNavigationStorageKey, 'true');
            window.location.assign(nextPath);
        }, rotationMs);
    }

    function renderAutoRotateState() {
        if (!autoRotateButton) {
            return;
        }

        autoRotateButton.classList.toggle('is-active', autoRotateEnabled);
        const actionLabel = autoRotateEnabled
            ? 'Pause automatic Pop Up rotation'
            : 'Start fullscreen Pop Up rotation';
        autoRotateButton.setAttribute('aria-label', actionLabel);
        autoRotateButton.setAttribute('title', actionLabel);
        autoRotateButton.innerHTML = `<i class="bi ${autoRotateEnabled ? 'bi-pause-fill' : 'bi-play-fill'}"></i>`;
    }

    function toggleAutoRotate() {
        autoRotateEnabled = !autoRotateEnabled;

        if (autoRotateEnabled) {
            closeSidebar();

            if (!isFullscreen()) {
                requestFullscreen().catch((error) => console.warn('Fullscreen request failed', error));
            }
        } else {
            sessionStorage.removeItem(rotationNavigationStorageKey);
            openSidebar();

            if (isFullscreen()) {
                exitFullscreen().catch((error) => console.warn('Exit fullscreen failed', error));
            }
        }

        sessionStorage.setItem(autoRotateStorageKey, String(autoRotateEnabled));
        renderAutoRotateState();
        scheduleRotation();
    }

    function requestFullscreen() {
        const element = document.documentElement;
        const request = element.requestFullscreen || element.webkitRequestFullscreen;
        return request ? request.call(element) : Promise.resolve();
    }

    function exitFullscreen() {
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        return exit ? exit.call(document) : Promise.resolve();
    }

    function isFullscreen() {
        return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    }

    function handleFullscreenChange() {
        queueChartResize();
    }

    function bindEvents() {
        autoRotateButton?.addEventListener('click', toggleAutoRotate);

        document.querySelectorAll('.js-sidebar-toggle').forEach((toggle) => {
            toggle.addEventListener('click', () => {
                window.setTimeout(() => {
                    syncSidebarState();
                    scheduleRotation();
                }, 0);
            });
        });

        document.addEventListener('fullscreenchange', handleFullscreenChange);
        document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
        window.addEventListener('resize', () => syncSidebarState(false));
    }

    function init() {
        if (!controls) {
            return;
        }

        const resumedFromRotation = sessionStorage.getItem(rotationNavigationStorageKey) === 'true';
        sessionStorage.removeItem(rotationNavigationStorageKey);

        if (resumedFromRotation && autoRotateEnabled) {
            closeSidebar();
        } else {
            autoRotateEnabled = false;
            sessionStorage.setItem(autoRotateStorageKey, 'false');
            syncSidebarState(false);
        }

        renderAutoRotateState();
        bindEvents();
        scheduleRotation();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();

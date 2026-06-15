(function () {
    'use strict';

    const config = window.popupPreConfig || {};
    const pages = Array.isArray(config.pages) ? config.pages : [];
    const rotationSecondsStorageKey = 'popup-pre-rotation-seconds';
    const rotationMsStorageKey = 'popup-pre-rotation-ms';
    const autoRotateStorageKey = 'popup-pre-auto-rotate';
    const rotationNavigationStorageKey = 'popup-pre-rotation-navigation';
    const controlsPositionStorageKey = 'popup-pre-controls-position';
    const sidebar = document.getElementById('sidebar');
    const controls = document.getElementById('popup-pre-controls');
    const dragHandle = document.getElementById('popup-pre-drag-handle');
    const autoRotateButton = document.getElementById('popup-pre-auto-rotate');
    const rotationSecondsInput = document.getElementById('popup-pre-rotation-seconds');
    const progress = document.getElementById('popup-pre-rotation-progress');

    let autoRotateEnabled = sessionStorage.getItem(autoRotateStorageKey) === 'true';
    let rotationMs = getInitialRotationMs();
    let controlsPosition = loadControlsPosition();
    let rotationTimer = null;
    let progressFrame = null;
    let rotationStartedAt = 0;
    let dragState = null;
    let dragRaf = 0;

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
        syncControlsPosition();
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

    function loadControlsPosition() {
        try {
            const raw = localStorage.getItem(controlsPositionStorageKey);
            if (!raw) {
                return null;
            }

            const parsed = JSON.parse(raw);
            if (!parsed || !Number.isFinite(parsed.left) || !Number.isFinite(parsed.top)) {
                return null;
            }

            return {
                left: Math.max(0, parsed.left),
                top: Math.max(0, parsed.top)
            };
        } catch {
            return null;
        }
    }

    function saveControlsPosition(position) {
        controlsPosition = position;
        localStorage.setItem(controlsPositionStorageKey, JSON.stringify(position));
        syncControlsPosition();
    }

    function getDefaultControlsPosition() {
        const top = 12;
        const left = isSidebarOpen() ? 272 : 12;
        return { left, top };
    }

    function syncControlsPosition() {
        if (!controls) {
            return;
        }

        const position = controlsPosition || getDefaultControlsPosition();
        const maxLeft = Math.max(12, window.innerWidth - controls.offsetWidth - 12);
        const maxTop = Math.max(12, window.innerHeight - controls.offsetHeight - 12);
        const left = Math.min(Math.max(position.left, 12), maxLeft);
        const top = Math.min(Math.max(position.top, 12), maxTop);

        controls.style.left = `${left}px`;
        controls.style.top = `${top}px`;
    }

    function beginDrag(event) {
        if (!controls || event.button !== 0) {
            return;
        }

        event.preventDefault();

        const rect = controls.getBoundingClientRect();
        dragState = {
            offsetX: event.clientX - rect.left,
            offsetY: event.clientY - rect.top,
            left: rect.left,
            top: rect.top
        };

        controls.classList.add('is-dragging');
        document.addEventListener('pointermove', handleDragMove);
        document.addEventListener('pointerup', endDrag, { once: true });
    }

    function handleDragMove(event) {
        if (!dragState || !controls) {
            return;
        }

        const maxLeft = Math.max(12, window.innerWidth - controls.offsetWidth - 12);
        const maxTop = Math.max(12, window.innerHeight - controls.offsetHeight - 12);
        dragState.left = Math.min(Math.max(event.clientX - dragState.offsetX, 12), maxLeft);
        dragState.top = Math.min(Math.max(event.clientY - dragState.offsetY, 12), maxTop);

        if (dragRaf) {
            return;
        }

        dragRaf = window.requestAnimationFrame(() => {
            dragRaf = 0;
            controls.style.left = `${dragState.left}px`;
            controls.style.top = `${dragState.top}px`;
        });
    }

    function endDrag() {
        document.removeEventListener('pointermove', handleDragMove);
        controls?.classList.remove('is-dragging');

        if (dragRaf) {
            cancelAnimationFrame(dragRaf);
            dragRaf = 0;
        }

        if (!controls) {
            dragState = null;
            return;
        }

        saveControlsPosition({
            left: Math.round(dragState?.left ?? controls.getBoundingClientRect().left),
            top: Math.round(dragState?.top ?? controls.getBoundingClientRect().top)
        });
        dragState = null;
    }

    function getInitialRotationMs() {
        const storedSeconds = Number.parseInt(localStorage.getItem(rotationSecondsStorageKey), 10);
        if (Number.isFinite(storedSeconds)) {
            return clampRotationMs(storedSeconds * 1000);
        }

        const storedMs = Number.parseInt(localStorage.getItem(rotationMsStorageKey), 10);
        if (Number.isFinite(storedMs)) {
            return clampRotationMs(storedMs);
        }

        return clampRotationMs(Number(config.rotationMs) || 30000);
    }

    function clampRotationMs(value) {
        return Math.min(Math.max(Number(value) || 30000, 10000), 3600000);
    }

    function getRotationSeconds() {
        return Math.round(rotationMs / 1000);
    }

    function syncRotationInput() {
        if (!rotationSecondsInput) {
            return;
        }

        rotationSecondsInput.value = String(getRotationSeconds());
    }

    function saveRotationSeconds(seconds) {
        const normalizedSeconds = Number.parseInt(seconds, 10);
        if (!Number.isFinite(normalizedSeconds)) {
            return;
        }

        rotationMs = clampRotationMs(normalizedSeconds * 1000);
        localStorage.setItem(rotationSecondsStorageKey, String(Math.round(rotationMs / 1000)));
        localStorage.setItem(rotationMsStorageKey, String(rotationMs));
        syncRotationInput();
        scheduleRotation();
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
        dragHandle?.addEventListener('pointerdown', beginDrag);
        rotationSecondsInput?.addEventListener('change', (event) => {
            saveRotationSeconds(event.target.value);
        });
        rotationSecondsInput?.addEventListener('blur', (event) => {
            saveRotationSeconds(event.target.value);
        });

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
        syncRotationInput();
        syncControlsPosition();
        bindEvents();
        scheduleRotation();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();

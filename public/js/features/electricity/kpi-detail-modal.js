import { createElectricityKpiDetailView } from './kpi-detail-view.js';

export function createElectricityKpiDetailModal({
    modalId = 'electricity-kpi-detail-modal',
    rootId = 'electricity-kpi-detail-root',
    titleId = 'electricity-kpi-detail-title',
    subtitleId = 'electricity-kpi-detail-subtitle'
} = {}) {
    let detailView = null;
    let isBound = false;
    let openToken = 0;
    let boundModal = null;
    let closeButtons = [];
    let onModalClick = null;
    let onKeyDown = null;

    function getModal() {
        return document.getElementById(modalId);
    }

    function close() {
        openToken += 1;
        const modal = getModal();
        const root = document.getElementById(rootId);

        detailView?.destroy();
        detailView = null;
        root?.replaceChildren();

        modal?.classList.remove('is-open');
        modal?.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('electricity-kpi-detail-open');
    }

    async function open(location) {
        const token = ++openToken;
        const modal = getModal();
        const root = document.getElementById(rootId);
        const title = document.getElementById(titleId);
        const subtitle = document.getElementById(subtitleId);

        if (!modal || !root) return;

        detailView?.destroy();
        detailView = null;
        root.replaceChildren();

        if (title) title.textContent = location || 'Electricity KPI Detail';
        if (subtitle) {
            subtitle.textContent =
                'Reference only. Solar and EVN are calculated separately; see Cost Analytics for detailed costs.';
        }

        modal.classList.add('is-open');
        modal.setAttribute('aria-hidden', 'false');
        document.body.classList.add('electricity-kpi-detail-open');

        detailView = createElectricityKpiDetailView({
            root,
            showSummaryCards: false,
            renderShell: true,
            initialLocation: location,
            hideLocationFilter: true,
            fixedLocation: location
        });
        const currentDetailView = detailView;
        await currentDetailView.start();
        if (token !== openToken) {
            currentDetailView.destroy();
            return;
        }
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                if (token === openToken) detailView?.resize?.();
            });
        });
    }

    function bind() {
        const modal = getModal();
        if (!modal || isBound) return;

        isBound = true;
        boundModal = modal;
        closeButtons = [...modal.querySelectorAll('[data-kpi-detail-close]')];
        closeButtons.forEach((element) => element.addEventListener('click', close));
        onModalClick = (event) => {
            if (event.target === modal || event.target?.dataset?.kpiDetailBackdrop === 'true') {
                close();
            }
        };
        onKeyDown = (event) => {
            if (event.key === 'Escape' && modal.classList.contains('is-open')) close();
        };
        modal.addEventListener('click', onModalClick);
        document.addEventListener('keydown', onKeyDown);
    }

    function destroy() {
        close();
        if (!isBound || !boundModal) return;

        closeButtons.forEach((element) => element.removeEventListener('click', close));
        boundModal.removeEventListener('click', onModalClick);
        document.removeEventListener('keydown', onKeyDown);
        closeButtons = [];
        boundModal = null;
        onModalClick = null;
        onKeyDown = null;
        isBound = false;
    }

    return { bind, open, close, destroy };
}

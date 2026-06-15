import { createElectricityKpiDashboard } from './electricity-kpi-dashboard.js';

export function createElectricityKpiDetailModal({
    modalId = 'electricity-kpi-detail-modal',
    rootId = 'electricity-kpi-detail-root',
    titleId = 'electricity-kpi-detail-title',
    subtitleId = 'electricity-kpi-detail-subtitle'
} = {}) {
    let dashboard = null;

    function getModal() {
        return document.getElementById(modalId);
    }

    function close() {
        const modal = getModal();
        const root = document.getElementById(rootId);

        if (dashboard) {
            dashboard.destroy();
            dashboard = null;
        }

        if (root) {
            root.innerHTML = '';
        }

        if (modal) {
            modal.classList.remove('is-open');
            modal.setAttribute('aria-hidden', 'true');
        }

        document.body.classList.remove('electricity-kpi-detail-open');
    }

    async function open(location) {
        const modal = getModal();
        const root = document.getElementById(rootId);
        const title = document.getElementById(titleId);
        const subtitle = document.getElementById(subtitleId);

        if (!modal || !root) {
            return;
        }

        if (dashboard) {
            dashboard.destroy();
            dashboard = null;
        }

        root.innerHTML = '';
        if (title) {
            title.textContent = location || 'Electricity KPI Detail';
        }
        if (subtitle) {
            subtitle.textContent = 'VND 금액은 참고용입니다. 현재 Solar 전력과 EVN 전력을 분리하여 계산할 수 없기 때문에, 더 정확한 금액을 확인하려면 Cost Analytics 페이지를 확인해 주세요.';
        }

        modal.classList.add('is-open');
        modal.setAttribute('aria-hidden', 'false');
        document.body.classList.add('electricity-kpi-detail-open');

        dashboard = createElectricityKpiDashboard({
            root,
            showSummaryCards: false,
            renderShell: true,
            initialLocation: location,
            hideLocationFilter: true,
            fixedLocation: location
        });
        await dashboard.start();
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                dashboard?.resize?.();
            });
        });
    }

    function bind() {
        const modal = getModal();
        if (!modal) {
            return;
        }

        modal.querySelectorAll('[data-kpi-detail-close]').forEach((element) => {
            element.addEventListener('click', close);
        });

        modal.addEventListener('click', (event) => {
            if (event.target === modal || event.target?.dataset?.kpiDetailBackdrop === 'true') {
                close();
            }
        });

        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && modal.classList.contains('is-open')) {
                close();
            }
        });
    }

    return {
        bind,
        open,
        close
    };
}

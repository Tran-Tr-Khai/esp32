const t = (source) => window.AppI18n?.t?.(source) || source;

function formatDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
}

function formatNumber(value, digits = 2) {
    const number = Number(value);
    return Number.isFinite(number) ? number.toFixed(digits) : '0.00';
}

function renderRows(data, normalizeMachineId) {
    return data.map((day, index) => {
        const count = Number(day.low_performance_count_80) || 0;
        const collapseId = `machine-list-${index}`;
        const percent = Number(day.percent_running) || 0;
        const percentClass = percent < 80 ? 'text-danger fw-bold' : 'text-success';
        const percentBadge = `<span class="badge ${percent < 80 ? 'bg-danger' : 'bg-success'}">${formatNumber(percent)}%</span>`;
        const machineButton = count > 0
            ? `<button class="btn btn-sm btn-outline-danger" type="button" data-bs-toggle="collapse" data-bs-target="#${collapseId}" aria-expanded="false" aria-controls="${collapseId}">${count} ${t('Machines')}</button>`
            : '<span class="text-muted">None</span>';
        let html = `
            <tr>
                <td class="text-center align-middle">${formatDate(day.date)}</td>
                <td class="text-center align-middle">${day.machine_count ?? 252}</td>
                <td class="text-center align-middle ${percentClass}">${percentBadge}</td>
                <td class="text-center align-middle">${formatNumber(day.running_hours)}</td>
                <td class="text-center align-middle">${formatNumber(day.stopped_hours)}</td>
                <td class="text-center align-middle">${formatNumber(day.changeover_hours)}</td>
                <td class="text-center align-middle fw-bold ${count > 0 ? 'text-danger' : ''}">${count}</td>
                <td class="text-center align-middle">${machineButton}</td>
            </tr>`;

        if (count > 0) {
            const machineButtons = String(day.low_performing_list_80 || '')
                .split(',')
                .map(normalizeMachineId)
                .filter(Boolean)
                .map((machineId) => `<button type="button" class="badge bg-danger text-decoration-none me-1 mb-1 border-0" data-machine-dashboard-id="${machineId}">#${machineId}</button>`)
                .join(' ');
            html += `
                <tr id="${collapseId}" class="collapse collapse-row bg-light">
                    <td colspan="8" class="p-3 text-start border-bottom-0">
                        <div class="alert alert-light border-danger m-0">
                            <strong class="text-danger small text-uppercase"><i class="bi bi-exclamation-triangle-fill me-1"></i>${t('Low Performing Machines (< 80%):')}</strong>
                            <div class="mt-2 d-flex flex-wrap">${machineButtons}</div>
                        </div>
                    </td>
                </tr>`;
        }
        return html;
    }).join('');
}

export function bindWeavingPerformanceReport({
    modalElement,
    getState,
    normalizeMachineId,
    openMachineDashboard
}) {
    if (!modalElement) return () => {};

    const tableBody = modalElement.querySelector('#performance-details-table-body');
    let pendingMachineDashboardId = '';

    function render(force = false) {
        if (!tableBody || (!force && !modalElement.classList.contains('show'))) return;
        const { data, filters, status } = getState();
        const today = new Date().toLocaleDateString('en-GB');
        modalElement.querySelector('#perf-modal-from-date').textContent = filters.fromDate || today;
        modalElement.querySelector('#perf-modal-to-date').textContent = filters.toDate || today;
        modalElement.querySelector('#perf-modal-exclude-date').textContent = filters.excludeDateString || 'None';

        if (status === 'loading') {
            tableBody.innerHTML = `<tr><td colspan="8" class="text-center py-4 text-muted">${t('Loading data...')}</td></tr>`;
            return;
        }
        if (status === 'error') {
            tableBody.innerHTML = `<tr><td colspan="8" class="text-center py-4 text-danger">${t('Data unavailable')}</td></tr>`;
            return;
        }
        if (!data.length) {
            tableBody.innerHTML = `<tr><td colspan="8" class="text-center py-4 text-muted">${t('No data available for the selected range.')}</td></tr>`;
            return;
        }

        tableBody.innerHTML = renderRows(data, normalizeMachineId);
        modalElement.querySelectorAll('[data-bs-toggle="tooltip"]').forEach((element) => {
            bootstrap.Tooltip.getInstance(element)?.dispose();
            new bootstrap.Tooltip(element);
        });
    }

    modalElement.addEventListener('show.bs.modal', () => render(true));
    modalElement.addEventListener('hidden.bs.modal', () => {
        if (!pendingMachineDashboardId) return;
        const machineId = pendingMachineDashboardId;
        pendingMachineDashboardId = '';
        openMachineDashboard(machineId);
    });

    document.addEventListener('click', (event) => {
        const trigger = event.target.closest?.('[data-machine-dashboard-id]');
        if (!trigger || !modalElement.contains(trigger)) return;
        const machineId = normalizeMachineId(trigger.dataset.machineDashboardId);
        if (!machineId) return;
        event.preventDefault();
        pendingMachineDashboardId = machineId;
        bootstrap.Modal.getOrCreateInstance(modalElement).hide();
    });

    return () => render();
}

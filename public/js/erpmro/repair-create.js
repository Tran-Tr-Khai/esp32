(() => {
    const dialog = document.getElementById('mro-repair-dialog');
    const form = document.getElementById('mro-repair-form');
    const opener = document.querySelector('[data-open-repair]');
    if (!dialog || !form || !opener) return;
    const errorBox = form.querySelector('.mro-plan-form-error');
    const submit = form.querySelector('button[type=submit]');
    const part = form.elements.partId;
    const quantity = form.elements.partQuantity;
    const status = form.elements.repairStatus;
    const finished = form.elements.finishedAt;
    const technician = form.elements.technician;
    const steps = form.elements.repairSteps;
    const sync = () => {
        quantity.required = Boolean(part.value);
        quantity.disabled = !part.value;
        if (!part.value) quantity.value = '';
        const completed = status.value === 'completed';
        finished.required = completed;
        finished.disabled = !completed;
        if (!completed) finished.value = '';
        technician.required = completed;
        steps.required = completed;
    };
    sync();
    part.addEventListener('change', sync);
    status.addEventListener('change', sync);
    opener.addEventListener('click', () => {
        errorBox.hidden = true;
        dialog.showModal();
        form.elements.incidentDate.focus();
    });
    dialog
        .querySelectorAll('[data-close-repair]')
        .forEach((button) => button.addEventListener('click', () => dialog.close()));
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (!form.reportValidity()) return;
        errorBox.hidden = true;
        submit.disabled = true;
        submit.textContent = 'Đang lưu...';
        try {
            const body = Object.fromEntries(new FormData(form));
            await window.erpmroApi.post(
                `/maintenance/api/machines/${encodeURIComponent(form.dataset.machineId)}/repairs`,
                body,
                'Không thể lưu lịch sử sửa chữa.'
            );
            window.location.hash = 'repairs';
            window.location.reload();
        } catch (error) {
            errorBox.textContent = error.message;
            errorBox.hidden = false;
            submit.disabled = false;
            submit.textContent = 'Lưu lịch sử';
        }
    });
})();

(() => {
    const dialog = document.querySelector('#mro-document-create-dialog');
    const form = document.querySelector('#mro-document-create-form');
    const message = dialog?.querySelector('[data-document-add-message]');
    const submit = form?.querySelector('[type="submit"]');
    const formTitle = dialog?.querySelector('[data-document-form-title]');
    const fileInput = form?.elements.file;
    const fileCaption = dialog?.querySelector('[data-document-file-caption]');
    const teamSelect = form?.elements.teamId;
    const workshopSelect = form?.elements.workshopName;
    const machineSelect = form?.elements.machineName;
    const customMachineField = dialog?.querySelector('[data-document-machine-custom-field]');
    const customMachineHelp = dialog?.querySelector('[data-document-machine-custom-help]');
    const customMachineInput = dialog?.querySelector('[data-document-machine-custom]');
    const groupNameInput = form?.elements.groupName;
    if (
        !dialog ||
        !form ||
        !message ||
        !submit ||
        !formTitle ||
        !fileInput ||
        !fileCaption ||
        !teamSelect ||
        !workshopSelect ||
        !machineSelect ||
        !customMachineField ||
        !customMachineHelp ||
        !customMachineInput ||
        !groupNameInput
    )
        return;

    const customMachineValue = '__custom__';

    function ensureOption(select, value, label, workshopName = '') {
        const normalized = String(value || '');
        if (!normalized) return '';
        const key = normalized.toLocaleLowerCase('vi');
        let option = [...select.options].find((item) => item.value.toLocaleLowerCase('vi') === key);
        if (!option) {
            option = document.createElement('option');
            option.value = normalized;
            option.textContent = label || normalized;
            select.add(option);
        }
        if (workshopName && !option.dataset.workshop) option.dataset.workshop = workshopName;
        return option.value;
    }

    function updateCustomMachineField() {
        const custom = machineSelect.value === customMachineValue;
        customMachineField.hidden = !custom;
        customMachineHelp.hidden = !custom;
        customMachineInput.required = custom;
        if (!custom) customMachineInput.value = '';
    }

    function filterMachinesForWorkshop() {
        const workshopName = workshopSelect.value;
        for (const option of machineSelect.options) {
            const optionWorkshop = option.dataset.workshop || '';
            const mismatched = Boolean(
                option.value &&
                workshopName &&
                optionWorkshop &&
                optionWorkshop.toLocaleLowerCase('vi') !== workshopName.toLocaleLowerCase('vi')
            );
            option.hidden = mismatched;
            option.disabled = mismatched;
        }
        if (machineSelect.selectedOptions[0]?.disabled) machineSelect.value = '';
    }

    function setAssignmentFields(workshopName, machineName) {
        const selectedWorkshop = ensureOption(workshopSelect, workshopName, workshopName);
        const selectedMachine = ensureOption(machineSelect, machineName, machineName, workshopName);
        workshopSelect.value = selectedWorkshop;
        machineSelect.value = selectedMachine;
        updateCustomMachineField();
        filterMachinesForWorkshop();
    }

    workshopSelect.addEventListener('change', filterMachinesForWorkshop);
    machineSelect.addEventListener('change', () => {
        updateCustomMachineField();
        if (machineSelect.value === customMachineValue) {
            window.requestAnimationFrame(() => {
                customMachineInput.focus({ preventScroll: true });
                customMachineInput.scrollIntoView({ block: 'nearest' });
            });
        }
        const workshopName = machineSelect.selectedOptions[0]?.dataset.workshop;
        if (workshopName && machineSelect.value !== customMachineValue) {
            workshopSelect.value = ensureOption(workshopSelect, workshopName, workshopName);
        }
        filterMachinesForWorkshop();
    });

    function setCreateMode() {
        form.reset();
        form.dataset.documentId = '';
        updateCustomMachineField();
        filterMachinesForWorkshop();
        formTitle.textContent = 'Thêm tài liệu';
        submit.textContent = 'Lưu tài liệu';
        fileCaption.textContent = 'Tệp tài liệu';
        fileInput.required = true;
        message.hidden = true;
        message.textContent = '';
        dialog.showModal();
    }

    document.querySelector('[data-open-document-create]')?.addEventListener('click', setCreateMode);

    document.querySelectorAll('[data-edit-document]').forEach((button) => {
        button.addEventListener('click', () => {
            form.reset();
            form.dataset.documentId = button.dataset.editDocument || '';
            teamSelect.value = button.dataset.documentTeam || '';
            form.elements.title.value = button.dataset.documentTitle || '';
            form.elements.documentType.value = button.dataset.documentType || 'other';
            setAssignmentFields(
                button.dataset.documentWorkshop || '',
                button.dataset.documentMachine || ''
            );
            groupNameInput.value = button.dataset.documentGroupName || '';
            formTitle.textContent = 'Chỉnh sửa tài liệu';
            submit.textContent = 'Lưu thay đổi';
            fileCaption.textContent = 'Thay tệp (không bắt buộc)';
            fileInput.required = false;
            message.hidden = true;
            message.textContent = '';
            dialog.showModal();
        });
    });

    dialog
        .querySelectorAll('[data-close-document-create]')
        .forEach((button) => button.addEventListener('click', () => dialog.close()));
    dialog.addEventListener('click', (event) => {
        if (event.target === dialog) dialog.close();
    });

    window.erpmroApi.bindForm({
        form,
        submitButton: submit,
        errorElement: message,
        fallbackMessage: 'Không thể tải tài liệu lên.',
        getButtonText: () => (form.dataset.documentId ? 'Lưu thay đổi' : 'Lưu tài liệu'),
        getLoadingText: () => 'Đang lưu…',
        validate: () =>
            machineSelect.value === customMachineValue && !workshopSelect.value
                ? 'Chọn workshop cho máy chưa có trong danh mục.'
                : '',
        request: () => {
            const documentId = form.dataset.documentId;
            const formData = new FormData(form);
            if (machineSelect.value === customMachineValue)
                formData.set('machineName', customMachineInput.value.trim());
            return window.erpmroApi.request(
                documentId
                    ? `/maintenance/api/documents/${encodeURIComponent(documentId)}`
                    : form.action,
                {
                    method: documentId ? 'PUT' : 'POST',
                    body: formData
                },
                'Không thể tải tài liệu lên.'
            );
        },
        onSuccess: () => {
            const editing = Boolean(form.dataset.documentId);
            dialog.close();
            if (editing) window.location.reload();
            else window.location.assign('/maintenance/documents');
        }
    });
})();

(() => {
    document.querySelectorAll('[data-pm-month-filter] [data-month-picker-input]').forEach((input) => {
        input.addEventListener('change', () => input.form?.requestSubmit());
    });
    const pmDialog = document.getElementById('mro-pm-checklist-dialog');
    const pmDialogTitle = document.getElementById('mro-pm-dialog-title');
    const pmDialogContent = pmDialog?.querySelector('[data-pm-dialog-content]');
    let activeCalendarButton = null;
    let checklistNeedsRefresh = false;
    let dialogRevision = 0;
    const pendingSteps = new Set();
    function refreshAfterSave() {
        if (pmDialog.open || pendingSteps.size || !checklistNeedsRefresh) return;
        checklistNeedsRefresh = false;
        window.location.reload();
    }
    document.querySelectorAll('[data-open-pm-checklist-template]').forEach((button) => {
        button.addEventListener('click', () => {
            const template = document.getElementById(button.dataset.openPmChecklistTemplate);
            if (!pmDialog || !pmDialogContent || !pmDialogTitle || !template) return;
            const content = template.content.cloneNode(true);
            const checklist = content.querySelector('[data-pm-checklist-view]');
            if (!checklist) return;
            checklist.hidden = false;
            pmDialogTitle.textContent = button.dataset.pmPlanTitle || 'Checklist PM';
            pmDialogContent.replaceChildren(content);
            dialogRevision += 1;
            activeCalendarButton = button;
            pmDialog.showModal();
        });
    });
    document.querySelectorAll('[data-open-pm-schedule]').forEach((button) => {
        button.addEventListener('click', () => {
            const template = document.getElementById(button.dataset.openPmSchedule);
            if (!pmDialog || !pmDialogContent || !pmDialogTitle || !template) return;
            pmDialogTitle.textContent = button.dataset.pmPlanTitle || 'Lịch và checklist';
            pmDialogContent.replaceChildren(template.content.cloneNode(true));
            dialogRevision += 1;
            activeCalendarButton = null;
            pmDialog.showModal();
        });
    });
    pmDialogContent?.addEventListener('click', (event) => {
        const calendarButton = event.target.closest('[data-open-pm-checklist]');
        if (calendarButton) {
            const checklistId = calendarButton.dataset.openPmChecklist;
            const checklist = [
                ...pmDialogContent.querySelectorAll('[data-pm-checklist-view]')
            ].find((view) => view.dataset.pmChecklistView === checklistId);
            const calendar = pmDialogContent.querySelector('[data-pm-calendar-view]');
            if (!checklist || !calendar) return;
            dialogRevision += 1;
            activeCalendarButton = calendarButton;
            calendar.hidden = true;
            checklist.hidden = false;
            pmDialogContent.scrollTop = 0;
            checklist.querySelector('[data-pm-checklist-back]')?.focus();
            return;
        }
        if (!event.target.closest('[data-pm-checklist-back]')) return;
        dialogRevision += 1;
        if (checklistNeedsRefresh) {
            pmDialog?.close();
            return;
        }
        pmDialogContent.querySelectorAll('[data-pm-checklist-view]').forEach((view) => {
            view.hidden = true;
        });
        const calendar = pmDialogContent.querySelector('[data-pm-calendar-view]');
        if (!calendar) {
            pmDialog?.close();
            activeCalendarButton?.focus();
            return;
        }
        calendar.hidden = false;
        pmDialogContent.scrollTop = 0;
        activeCalendarButton?.focus();
    });
    pmDialogContent?.addEventListener('submit', async (event) => {
        const form = event.target.closest('[data-pm-step-form]');
        if (!form) return;
        event.preventDefault();
        const button = event.submitter;
        if (!button || !['pass', 'fail'].includes(button.value)) return;
        const step = form.closest('.mro-pm-checklist-step');
        const resultLabel = step?.querySelector('.mro-pm-checklist-result');
        const checklistView = form.closest('[data-pm-checklist-view]');
        const requestRevision = dialogRevision;
        const payload = new URLSearchParams(new FormData(form));
        payload.set('result', button.value);
        form.querySelectorAll('button').forEach((item) => {
            item.disabled = true;
        });
        if (pendingSteps.has(form.action)) {
            form.querySelectorAll('button').forEach((item) => { item.disabled = false; });
            return;
        }
        pendingSteps.add(form.action);
        try {
            const saved = await window.erpmroApi.postForm(
                form.action,
                payload,
                'Không thể lưu kết quả.'
            );
            checklistNeedsRefresh = true;
            if (!pmDialog.open) return;
            if (requestRevision !== dialogRevision || !checklistView?.isConnected) return;
            resultLabel.textContent = saved.result === 'pass' ? 'Đã làm' : 'Chưa làm';
            resultLabel.classList.toggle('is-pass', saved.result === 'pass');
            resultLabel.classList.toggle('is-fail', saved.result === 'fail');
            form.querySelector('.mro-pm-step-action.is-pass')?.classList.toggle(
                'is-selected',
                saved.result === 'pass'
            );
            form.querySelector('.mro-pm-step-action.is-fail')?.classList.toggle(
                'is-selected',
                saved.result === 'fail'
            );
            let note = step.querySelector('.mro-pm-step-note');
            if (saved.note) {
                if (!note) {
                    note = document.createElement('small');
                    note.className = 'mro-pm-step-note';
                    step.querySelector('.mro-pm-step-main').append(note);
                }
                note.textContent = saved.note;
            } else note?.remove();
            if (saved.completed) {
                checklistView.querySelectorAll('[data-pm-step-form]').forEach((item) => {
                    item.remove();
                });
            }
        } catch (error) {
            window.alert(error.message || 'Không thể lưu kết quả. Vui lòng thử lại.');
        } finally {
            pendingSteps.delete(form.action);
            refreshAfterSave();
            form.querySelectorAll('button').forEach((item) => {
                item.disabled = false;
            });
        }
    });
    pmDialogContent?.addEventListener('click', (event) => {
        const button = event.target.closest('[data-pm-step-form] button[value]');
        if (!button) return;
        const measuredValue = button.closest('form')?.querySelector('[name="measuredValue"]');
        if (measuredValue) measuredValue.required = button.value === 'pass';
    });
    pmDialog
        ?.querySelector('[data-close-pm-dialog]')
        ?.addEventListener('click', () => pmDialog.close());
    pmDialog?.addEventListener('close', refreshAfterSave);
    pmDialog?.addEventListener('click', (event) => {
        if (event.target === pmDialog) pmDialog.close();
    });
    const dialog = document.getElementById('mro-plan-dialog');
    const form = document.getElementById('mro-plan-form');
    const opener = document.querySelector('[data-open-plan]');
    if (!dialog || !form) return;
    const errorBox = form.querySelector('.mro-plan-form-error');
    const submit = form.querySelector('button[type=submit]');
    const machineSearch = form.querySelector('[data-machine-search]');
    const machineOptions = [...form.querySelectorAll('[data-machine-option]')];
    const selectionCount = form.querySelector('[data-machine-selection-count]');
    const machineGroupInput = form.querySelector('[data-machine-group-input]');
    const selectMachineGroup = form.querySelector('[data-select-machine-group]');
    const clearMachineSelection = form.querySelector('[data-clear-machine-selection]');
    const machineGroupStatus = form.querySelector('[data-machine-group-status]');
    const updateSelectionCount = () => {
        const count = form.querySelectorAll('input[name="machineIds"]:checked').length;
        if (selectionCount) selectionCount.textContent = `${count} thiết bị đã chọn`;
        if (clearMachineSelection) clearMachineSelection.disabled = count === 0;
        return count;
    };
    const filterMachineOptions = () => {
        const term = machineSearch.value.trim().toLocaleLowerCase('vi');
        machineOptions.forEach((option) => {
            option.hidden = term && !option.dataset.search.includes(term);
        });
    };
    machineSearch?.addEventListener('input', filterMachineOptions);
    machineGroupInput?.addEventListener('input', () => {
        if (selectMachineGroup) selectMachineGroup.disabled = !machineGroupInput.value.trim();
        if (machineGroupStatus) machineGroupStatus.textContent = '';
    });
    machineGroupInput?.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        if (!selectMachineGroup?.disabled) selectMachineGroup.click();
    });
    selectMachineGroup?.addEventListener('click', () => {
        const group = machineGroupInput?.value.trim().toLocaleUpperCase('vi');
        if (!group) return;
        const members = machineOptions.filter((option) => option.dataset.group === group);
        if (!members.length) {
            if (machineGroupStatus) machineGroupStatus.textContent = 'Không tìm thấy nhóm máy.';
            return;
        }
        const newlySelected = members.filter((option) => {
            const checkbox = option.querySelector('input[name="machineIds"]');
            if (!checkbox || checkbox.checked) return false;
            checkbox.checked = true;
            return true;
        }).length;
        if (machineSearch) {
            machineSearch.value = group;
            filterMachineOptions();
        }
        updateSelectionCount();
        if (machineGroupStatus) {
            machineGroupStatus.textContent = newlySelected
                ? 'Đã thêm máy trong nhóm đã chọn.'
                : 'Nhóm này đã được chọn đầy đủ.';
        }
        machineGroupInput.value = '';
        selectMachineGroup.disabled = true;
    });
    clearMachineSelection?.addEventListener('click', () => {
        form.querySelectorAll('input[name="machineIds"]:checked').forEach((checkbox) => {
            checkbox.checked = false;
        });
        updateSelectionCount();
        if (machineGroupStatus) machineGroupStatus.textContent = 'Đã bỏ chọn tất cả thiết bị.';
    });
    machineOptions.forEach((option) => {
        option.querySelector('input[name="machineIds"]')?.addEventListener('change', () => {
            updateSelectionCount();
            if (machineGroupStatus) machineGroupStatus.textContent = '';
        });
    });
    updateSelectionCount();
    const part = form.elements.partId;
    const quantity = form.elements.partQuantity;
    const syncPart = () => {
        quantity.required = Boolean(part.value);
        quantity.disabled = !part.value;
        if (!part.value) quantity.value = '';
    };
    syncPart();
    part.addEventListener('change', syncPart);
    const drafts = JSON.parse(form.dataset.drafts || '{}');
    const due = form.elements.firstDueDate;
    const minDate = due.min;
    let editing;
    function openPlan(draft) {
        editing = draft;
        form.reset();
        due.min = draft ? '' : minDate;
        part.querySelector('[data-legacy-part]')?.remove();
        if (draft) {
            if (draft.partId && ![...part.options].some((o) => o.value === String(draft.partId))) {
                const option = new Option('#' + draft.partId, draft.partId);
                option.dataset.legacyPart = '';
                part.add(option);
            }
            const { machineIds, ...fields } = draft;
            window.erpmroApi.setFormValues(form, fields);
            for (const box of form.querySelectorAll('[name="machineIds"]'))
                box.checked = machineIds.includes(box.value);
        }
        filterMachineOptions();
        updateSelectionCount();
        syncPart();
        machineGroupStatus.textContent = '';
        selectMachineGroup.disabled = true;
        errorBox.hidden = true;
        dialog.querySelector('h2').textContent = draft ? 'Sửa kế hoạch PM' : 'Tạo kế hoạch PM';
        submit.textContent = draft ? 'Lưu thay đổi' : 'Tạo kế hoạch PM';
        dialog.showModal();
        dialog.scrollTop = 0;
        machineSearch.focus({ preventScroll: true });
    }
    opener?.addEventListener('click', () => openPlan(null));
    document.querySelectorAll('[data-edit-plan]').forEach((button) => {
        const draft = drafts[button.dataset.editPlan];
        if (draft) button.addEventListener('click', () => openPlan(draft));
    });
    dialog
        .querySelectorAll('[data-close-plan]')
        .forEach((button) => button.addEventListener('click', () => dialog.close()));
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (submit.disabled || !form.reportValidity()) return;
        errorBox.hidden = true;
        if (!form.querySelector('input[name="machineIds"]:checked')) {
            errorBox.textContent = 'Chọn ít nhất một thiết bị áp dụng PM.';
            errorBox.hidden = false;
            return;
        }
        submit.disabled = true;
        submit.textContent = editing ? 'Đang lưu…' : 'Đang tạo...';
        try {
            const formData = new FormData(form);
            const body = Object.fromEntries(formData);
            body.machineIds = formData.getAll('machineIds');
            body.defaultMachineId = form.dataset.machineId;
            if (editing) {
                body.planId = editing.planId;
                body.revision = editing.revision;
            }
            const result = await window.erpmroApi.post(
                '/maintenance/api/pm-plans',
                body,
                editing ? 'Không thể lưu kế hoạch PM.' : 'Không thể tạo kế hoạch PM.'
            );
            if (editing) return window.location.reload();
            window.location.assign(`${result.url}#plans`);
        } catch (error) {
            errorBox.textContent = error.message;
            errorBox.hidden = false;
            submit.disabled = false;
            submit.textContent = editing ? 'Lưu thay đổi' : 'Tạo kế hoạch PM';
        }
    });
})();

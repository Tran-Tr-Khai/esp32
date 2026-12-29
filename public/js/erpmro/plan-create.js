(() => {
    const pmDialog = document.getElementById('mro-pm-checklist-dialog');
    const pmDialogTitle = document.getElementById('mro-pm-dialog-title');
    const pmDialogContent = pmDialog?.querySelector('[data-pm-dialog-content]');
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
            pmDialogTitle.textContent = button.dataset.pmPlanTitle || 'Checklist PM';
            pmDialogContent.replaceChildren(content);
            dialogRevision += 1;
            pmDialog.showModal();
        });
    });
    function closeEvidence(form) {
        form.querySelector('[data-step-evidence]').hidden = true;
        for (const button of form.querySelectorAll('[data-open-step-evidence]')) {
            button.hidden = false;
            button.setAttribute('aria-expanded', 'false');
        }
        const measured = form.elements.measuredValue;
        if (measured) measured.required = measured.disabled = false;
        form.elements.performedByName.required = false;
    }
    pmDialogContent?.addEventListener('click', (event) => {
        const openEvidence = event.target.closest('[data-open-step-evidence]');
        if (openEvidence) {
            const form = openEvidence.closest('[data-pm-step-form]');
            const evidence = form?.querySelector('[data-step-evidence]');
            if (!form || !evidence) return;
            const measuredValue = form.querySelector('[name="measuredValue"]');
            const failed = openEvidence.value === 'fail';
            if (measuredValue) {
                measuredValue.required = !failed;
                measuredValue.disabled = failed;
            }
            const performer = evidence.querySelector('[name="performedByName"]');
            performer.required = !failed;
            for (const field of [performer, form.elements.photo]) {
                field.closest('label').hidden = failed;
                field.disabled = failed;
            }
            const save = evidence.querySelector('[type="submit"]');
            save.value = failed ? 'fail' : 'pass';
            save.textContent = failed ? 'Lưu chưa làm' : 'Lưu hoàn thành';
            const focusField = failed ? form.elements.note : performer;
            evidence.hidden = false;
            for (const button of form.querySelectorAll('[data-open-step-evidence]'))
                button.hidden = true;
            openEvidence.setAttribute('aria-expanded', 'true');
            focusField.focus({ preventScroll: true });
            evidence.scrollIntoView({ block: 'nearest' });
            return;
        }
        const cancelEvidence = event.target.closest('[data-cancel-step-evidence]');
        if (cancelEvidence) {
            const form = cancelEvidence.closest('[data-pm-step-form]');
            const evidence = form?.querySelector('[data-step-evidence]');
            if (!form || !evidence) return;
            closeEvidence(form);
            return;
        }

        const actionButton = event.target.closest('[data-pm-step-form] button[value]');
        if (!actionButton) return;
        const measuredValue = actionButton.closest('form')?.querySelector('[name="measuredValue"]');
        if (measuredValue) measuredValue.required = actionButton.value === 'pass';
        if (actionButton.value === 'fail') {
            actionButton.closest('form').querySelector('[name="performedByName"]').required = false;
        }
    });
    pmDialogContent?.addEventListener('keydown', (event) => {
        if (
            event.key === 'Enter' &&
            event.target instanceof HTMLInputElement &&
            event.target.closest('[data-pm-step-form]')
        ) {
            event.preventDefault();
        }
    });
    pmDialogContent?.addEventListener('submit', async (event) => {
        const form = event.target.closest('[data-pm-step-form]');
        if (!form) return;
        event.preventDefault();
        const button = event.submitter;
        if (!button || !['pass', 'fail'].includes(button.value)) return;
        const reason = form.elements.note;
        if (reason.required && !reason.value.trim()) {
            reason.value = '';
            reason.reportValidity();
            return;
        }
        const step = form.closest('.mro-pm-checklist-step');
        const resultLabel = step?.querySelector('.mro-pm-checklist-result');
        const checklistView = form.closest('[data-pm-checklist-view]');
        const requestRevision = dialogRevision;
        const payload = new FormData(form);
        payload.set('result', button.value);
        if (button.value !== 'pass') {
            payload.delete('performedByName');
            if (!reason.required) payload.delete('note');
            payload.delete('photo');
        }
        form.querySelectorAll('button').forEach((item) => {
            item.disabled = true;
        });
        if (pendingSteps.has(form.action)) {
            form.querySelectorAll('button').forEach((item) => {
                item.disabled = false;
            });
            return;
        }
        pendingSteps.add(form.action);
        const back = pmDialog.querySelector('[data-week-back]');
        if (back) back.disabled = true;
        try {
            const saved = await window.erpmroApi.request(
                form.action,
                { method: 'POST', headers: { Accept: 'application/json' }, body: payload },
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
            closeEvidence(form);
            let note = step.querySelector('.mro-pm-step-note');
            if (saved.note) {
                if (!note) {
                    note = document.createElement('small');
                    note.className = 'mro-pm-step-note';
                    step.querySelector('.mro-pm-step-main').append(note);
                }
                note.textContent = saved.note;
            } else note?.remove();
            let performer = step.querySelector('[data-step-performer]');
            if (saved.performedByName) {
                if (!performer) {
                    performer = document.createElement('small');
                    performer.className = 'mro-pm-step-performer';
                    performer.dataset.stepPerformer = '';
                    step.querySelector('.mro-pm-step-main').append(performer);
                }
                performer.textContent = `Người thực hiện · ${saved.performedByName}`;
            }
            if (saved.photoUrl) {
                let photo = step.querySelector('[data-step-photo]');
                if (!photo) {
                    photo = document.createElement('a');
                    photo.className = 'mro-pm-step-photo';
                    photo.dataset.stepPhoto = '';
                    photo.target = '_blank';
                    photo.rel = 'noopener noreferrer';
                    const image = document.createElement('img');
                    image.alt = 'Ảnh checklist';
                    image.loading = 'lazy';
                    photo.append(image);
                    step.querySelector('.mro-pm-step-main').append(photo);
                }
                photo.href = saved.photoUrl;
                photo.querySelector('img').src = `${saved.photoUrl}?size=thumb&v=${Date.now()}`;
            }
            checklistView.dispatchEvent(
                new CustomEvent('pm-step-saved', { bubbles: true, detail: saved })
            );
            if (saved.completed) {
                checklistView.querySelectorAll('[data-pm-step-form]').forEach((item) => {
                    item.remove();
                });
            }
        } catch (error) {
            window.alert(error.message || 'Không thể lưu kết quả. Vui lòng thử lại.');
        } finally {
            pendingSteps.delete(form.action);
            if (back) back.disabled = pendingSteps.size > 0;
            refreshAfterSave();
            form.querySelectorAll('button').forEach((item) => {
                item.disabled = false;
            });
        }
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
    const machineGroupSuggestions = machineGroupInput
        ?.closest('[data-mro-autocomplete]')
        ?.querySelector('[role="listbox"]');
    const selectMachineGroup = form.querySelector('[data-select-machine-group]');
    const clearMachineSelection = form.querySelector('[data-clear-machine-selection]');
    const machineGroupStatus = form.querySelector('[data-machine-group-status]');
    const partSearch = form.querySelector('[data-part-search]');
    const partOptions = [...form.querySelectorAll('[data-part-option]')];
    const partQuantity = form.querySelector('[data-part-quantity]');
    const addPlanPart = form.querySelector('[data-add-plan-part]');
    const selectedPlanParts = form.querySelector('[data-selected-plan-parts]');
    const planPartStatus = form.querySelector('[data-plan-part-status]');
    const scopedSiteCode = String(form.dataset.scopeSite || '').toLocaleUpperCase('vi');
    let pendingPart = null;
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
    const updateMachineGroupInput = () => {
        if (selectMachineGroup) selectMachineGroup.disabled = !machineGroupInput.value.trim();
        if (machineGroupStatus) machineGroupStatus.textContent = '';
    };
    machineGroupInput?.addEventListener('input', updateMachineGroupInput);
    machineGroupInput?.addEventListener('change', updateMachineGroupInput);
    machineGroupInput?.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        if (machineGroupInput.getAttribute('aria-activedescendant')) return;
        event.preventDefault();
        if (machineGroupSuggestions?.hidden && !selectMachineGroup?.disabled)
            selectMachineGroup.click();
    });
    selectMachineGroup?.addEventListener('click', () => {
        const group = machineGroupInput?.value.trim().toLocaleUpperCase('vi');
        if (!group) return;
        const members = machineOptions.filter(
            (option) =>
                option.dataset.group === group &&
                (!scopedSiteCode ||
                    scopedSiteCode === 'ALL' ||
                    String(option.dataset.site || '').toLocaleUpperCase('vi') === scopedSiteCode)
        );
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
    const selectedParts = () =>
        [...selectedPlanParts.querySelectorAll('[data-selected-plan-part]')].map((row) => ({
            itemId: Number(row.dataset.itemId),
            quantity: Number(row.dataset.quantity)
        }));
    const renderSelectedParts = (parts = []) => {
        selectedPlanParts.replaceChildren();
        for (const part of parts) {
            const itemId = String(part.itemId ?? part.item_id ?? '');
            const quantityValue = Number(part.quantity ?? part.quantity_expected ?? 0);
            if (!itemId || !Number.isFinite(quantityValue) || quantityValue <= 0) continue;
            const option = partOptions.find((item) => item.dataset.partId === itemId);
            const row = document.createElement('div');
            row.className = 'mro-plan-selected-part';
            row.dataset.selectedPlanPart = '';
            row.dataset.itemId = itemId;
            row.dataset.quantity = String(quantityValue);
            const itemInput = document.createElement('input');
            itemInput.type = 'hidden';
            itemInput.name = 'planPartItemIds';
            itemInput.value = itemId;
            const quantityInput = document.createElement('input');
            quantityInput.type = 'hidden';
            quantityInput.name = 'planPartQuantities';
            quantityInput.value = String(quantityValue);
            const label = document.createElement('span');
            label.textContent = `${option?.dataset.value || `Phụ tùng #${itemId}`} · ${quantityValue}${option?.dataset.unit ? ` ${option.dataset.unit}` : ''} / máy / lượt`;
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.dataset.removePlanPart = '';
            remove.setAttribute(
                'aria-label',
                `Bỏ ${option?.dataset.value || `phụ tùng ${itemId}`}`
            );
            remove.textContent = '×';
            row.append(itemInput, quantityInput, label, remove);
            selectedPlanParts.append(row);
        }
    };
    const clearPendingPart = () => {
        pendingPart = null;
        addPlanPart.disabled = true;
        partQuantity.value = '';
    };
    partSearch?.addEventListener('input', () => {
        clearPendingPart();
        if (planPartStatus) planPartStatus.textContent = '';
    });
    partSearch?.addEventListener('change', () => {
        pendingPart = partOptions.find(
            (option) => option.dataset.optionId === partSearch.dataset.selectedOptionId
        );
        addPlanPart.disabled = !pendingPart;
        if (!pendingPart && planPartStatus && partSearch.value)
            planPartStatus.textContent = 'Chọn một phụ tùng trong danh sách gợi ý.';
    });
    partSearch?.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') event.preventDefault();
    });
    partQuantity?.addEventListener('input', () => {
        addPlanPart.disabled = !pendingPart || !partQuantity.value;
    });
    addPlanPart?.addEventListener('click', () => {
        const quantityValue = Number(partQuantity.value);
        if (!pendingPart) return;
        if (!Number.isFinite(quantityValue) || quantityValue <= 0 || quantityValue > 100000) {
            planPartStatus.textContent = 'Nhập số lượng lớn hơn 0 và không quá 100.000.';
            partQuantity.focus();
            return;
        }
        const existing = [...selectedPlanParts.querySelectorAll('[data-selected-plan-part]')].find(
            (row) => row.dataset.itemId === pendingPart.dataset.partId
        );
        if (existing) existing.dataset.quantity = String(quantityValue);
        const nextParts = selectedParts().filter(
            (part) => part.itemId !== Number(pendingPart.dataset.partId)
        );
        nextParts.push({ itemId: Number(pendingPart.dataset.partId), quantity: quantityValue });
        renderSelectedParts(nextParts);
        clearPendingPart();
        partSearch.value = '';
        delete partSearch.dataset.selectedOptionId;
        planPartStatus.textContent = '';
    });
    selectedPlanParts?.addEventListener('click', (event) => {
        const remove = event.target.closest('[data-remove-plan-part]');
        if (!remove) return;
        remove.closest('[data-selected-plan-part]')?.remove();
    });
    const drafts = JSON.parse(form.dataset.drafts || '{}');
    const due = form.elements.firstDueDate;
    const minDate = due.min;
    let editing;
    function openPlan(draft) {
        editing = draft;
        form.reset();
        due.min = draft ? '' : minDate;
        clearPendingPart();
        delete partSearch.dataset.selectedOptionId;
        if (draft) {
            const { machineIds, ...fields } = draft;
            window.erpmroApi.setFormValues(form, fields);
            for (const box of form.querySelectorAll('[name="machineIds"]'))
                box.checked = machineIds.includes(box.value);
        }
        renderSelectedParts(
            draft?.parts ||
                (draft?.partId ? [{ itemId: draft.partId, quantity: draft.partQuantity }] : [])
        );
        filterMachineOptions();
        updateSelectionCount();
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
    if (form.dataset.openOnLoad === 'true') openPlan(null);
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (submit.disabled || !form.reportValidity()) return;
        errorBox.hidden = true;
        if (!form.querySelector('input[name="machineIds"]:checked')) {
            errorBox.textContent = 'Chọn ít nhất một thiết bị áp dụng PM.';
            errorBox.hidden = false;
            return;
        }
        if (partSearch?.value.trim()) {
            errorBox.textContent = 'Chọn phụ tùng từ danh sách gợi ý và thêm vào kế hoạch, hoặc xóa nội dung đang nhập.';
            errorBox.hidden = false;
            partSearch.focus();
            return;
        }
        submit.disabled = true;
        submit.textContent = editing ? 'Đang lưu…' : 'Đang tạo...';
        try {
            const formData = new FormData(form);
            const body = Object.fromEntries(formData);
            body.machineIds = formData.getAll('machineIds');
            body.parts = selectedParts();
            delete body.planPartItemIds;
            delete body.planPartQuantities;
            body.defaultMachineId = form.dataset.machineId;
            if (editing) {
                body.planId = editing.planId;
                body.revision = editing.revision;
            }
            await window.erpmroApi.post(
                '/maintenance/api/pm-plans',
                body,
                editing ? 'Không thể lưu kế hoạch PM.' : 'Không thể tạo kế hoạch PM.'
            );
            if (editing) return window.location.reload();
            window.location.assign(form.dataset.returnUrl);
        } catch (error) {
            errorBox.textContent = error.message;
            errorBox.hidden = false;
            submit.disabled = false;
            submit.textContent = editing ? 'Lưu thay đổi' : 'Tạo kế hoạch PM';
        }
    });
})();

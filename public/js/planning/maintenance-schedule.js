/** Maintenance calendar, plan management and overall job status. */
(() => {
    const root = document.getElementById('maintenanceSchedulePage');
    if (!root) return;

    const planForm = document.getElementById('maintenanceSchedulePlanForm');
    const occurrenceForm = document.getElementById('maintenanceScheduleOccurrenceForm');
    const planModal = document.getElementById('maintenanceSchedulePlanModal');
    const occurrenceModal = document.getElementById('maintenanceScheduleOccurrenceModal');
    const calendarForm = document.getElementById('maintenanceScheduleCalendarFilters');

    // Thu nhỏ các cột cố định để dành thêm chỗ cho ngày trong lịch.
    // Chiều rộng chỉ được lưu trên trình duyệt, không thay đổi dữ liệu kế hoạch.
    const matrix = root.querySelector('.maintenance-month-matrix');
    const matrixColumnWidths = {
        equipment: { min: 120, max: 258 },
        team: { min: 70, max: 118 },
        progress: { min: 80, max: 145 }
    };
    let savedColumnWidths = {};
    try { savedColumnWidths = JSON.parse(localStorage.getItem('maintenance-matrix-widths') || '{}') || {}; } catch (_) { /* storage may be unavailable */ }
    function setMatrixWidth(handle, value) {
        const name = handle.dataset.resizeColumn;
        const { min, max } = matrixColumnWidths[name];
        const width = Math.max(min, Math.min(max, Math.round(Number(value))));
        if (!Number.isFinite(width)) return;
        matrix.style.setProperty(`--matrix-${name}-width`, `${width}px`);
        matrix.querySelectorAll(`[data-resize-column="${name}"]`).forEach((resizeHandle) => {
            resizeHandle.setAttribute('aria-valuemin', min);
            resizeHandle.setAttribute('aria-valuemax', max);
            resizeHandle.setAttribute('aria-valuenow', width);
        });
        savedColumnWidths[name] = width;
    }
    function saveMatrixWidths() {
        try { localStorage.setItem('maintenance-matrix-widths', JSON.stringify(savedColumnWidths)); } catch (_) { /* storage may be unavailable */ }
    }
    matrix?.querySelectorAll('[data-resize-column]').forEach((handle) => {
        const name = handle.dataset.resizeColumn;
        setMatrixWidth(handle, savedColumnWidths[name] ?? matrixColumnWidths[name].max);
        handle.addEventListener('pointerdown', (event) => {
            if (event.button !== 0) return;
            event.preventDefault();
            const startX = event.clientX;
            const startWidth = Number(handle.getAttribute('aria-valuenow'));
            handle.setPointerCapture(event.pointerId);
            const move = (moveEvent) => setMatrixWidth(handle, startWidth + (moveEvent.clientX - startX) * (name === 'progress' ? -1 : 1));
            const finish = () => {
                handle.removeEventListener('pointermove', move);
                handle.removeEventListener('pointerup', finish);
                handle.removeEventListener('pointercancel', finish);
                saveMatrixWidths();
            };
            handle.addEventListener('pointermove', move);
            handle.addEventListener('pointerup', finish);
            handle.addEventListener('pointercancel', finish);
        });
        handle.addEventListener('keydown', (event) => {
            if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
            event.preventDefault();
            const direction = event.key === 'ArrowRight' ? 1 : -1;
            setMatrixWidth(handle, Number(handle.getAttribute('aria-valuenow')) + 10 * direction * (name === 'progress' ? -1 : 1));
            saveMatrixWidths();
        });
    });

    if (calendarForm) {
        const yearInput = calendarForm.elements.year;
        const monthInput = calendarForm.elements.month;
        const submit = () => calendarForm.requestSubmit();
        yearInput.addEventListener('change', submit);
        monthInput.addEventListener('change', submit);
        calendarForm.elements.team.addEventListener('change', submit);
        calendarForm.querySelectorAll('[data-calendar-nav]').forEach((button) => button.addEventListener('click', () => {
            yearInput.value = Math.max(1900, Math.min(2100, Number(yearInput.value) + Number(button.dataset.calendarNav)));
            submit();
        }));
    }

    /** Gửi request JSON đến API lịch bảo trì và ném lỗi khi server từ chối. */
    async function request(url, options = {}) {
        const response = await fetch(url, {
            credentials: 'same-origin',
            ...options,
            headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...options.headers }
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.message || `Request failed (${response.status})`);
        return data;
    }

    /** Hiển thị thông báo cạnh biểu mẫu có định danh tương ứng. */
    function showMessage(id, message) {
        const element = document.getElementById(id);
        if (!element) return;
        element.textContent = message || '';
        element.classList.toggle('is-visible', Boolean(message));
    }

    // Xóa plan yêu cầu nhập lại mật khẩu cấp 2 cho từng lần xác nhận.
    const deletePlanModal = document.getElementById('maintenanceDeletePlanModal');
    const deletePlanForm = document.getElementById('maintenanceDeletePlanForm');
    deletePlanModal?.addEventListener('show.bs.modal', (event) => {
        deletePlanForm.reset();
        deletePlanForm.elements.planId.value = event.relatedTarget?.dataset.deletePlanId || '';
        deletePlanModal.querySelector('[data-delete-plan-label]').textContent = event.relatedTarget?.dataset.deletePlanName || '';
        showMessage('maintenanceDeletePlanMessage', '');
    });
    deletePlanModal?.addEventListener('hidden.bs.modal', () => { deletePlanForm.elements.password.value = ''; });
    deletePlanForm?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const submit = deletePlanForm.querySelector('[type="submit"]');
        submit.disabled = true;
        showMessage('maintenanceDeletePlanMessage', '');
        try {
            await request(`/planning/api/maintenance-schedule/plans/${encodeURIComponent(deletePlanForm.elements.planId.value)}`, {
                method: 'DELETE', body: JSON.stringify({ password: deletePlanForm.elements.password.value })
            });
            deletePlanForm.elements.password.value = '';
            window.location.reload();
        } catch (error) {
            deletePlanForm.elements.password.value = '';
            showMessage('maintenanceDeletePlanMessage', error.message);
            submit.disabled = false;
        }
    });

    const checklist = document.getElementById('maintenancePlanChecklist');
    function addChecklistItem(title = '', id = '') {
        const row = document.createElement('div');
        row.className = 'maintenance-checklist-item';
        const input = document.createElement('input');
        input.className = 'form-control';
        input.maxLength = 240;
        input.placeholder = 'Checklist item';
        input.setAttribute('aria-label', 'Checklist item');
        input.value = title;
        input.dataset.itemId = id;
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'maintenance-remove-item';
        remove.setAttribute('aria-label', 'Remove checklist item');
        remove.title = 'Remove checklist item';
        remove.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>';
        remove.addEventListener('click', () => { row.remove(); storeDraft(); });
        row.append(input, remove);
        checklist.append(row);
    }
    document.querySelector('[data-add-checklist-item]')?.addEventListener('click', () => {
        addChecklistItem();
        checklist.lastElementChild.querySelector('input').focus();
        storeDraft();
    });
    function weekValue(dateText) {
        const date = new Date(`${dateText}T00:00:00Z`);
        date.setUTCDate(date.getUTCDate() + 3 - (date.getUTCDay() + 6) % 7);
        const year = date.getUTCFullYear();
        const jan4 = new Date(Date.UTC(year, 0, 4));
        jan4.setUTCDate(jan4.getUTCDate() - (jan4.getUTCDay() + 6) % 7 + 3);
        const number = Math.round((date - jan4) / 604800000) + 1;
        return `${year}-W${String(number).padStart(2, '0')}`;
    }
    function weekMonday(value) {
        const match = /^(\d{4})-W(\d{2})$/.exec(value);
        if (!match) return '';
        const date = new Date(Date.UTC(Number(match[1]), 0, 4));
        date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7 + (Number(match[2]) - 1) * 7);
        return weekValue(date.toISOString().slice(0, 10)) === value ? date.toISOString().slice(0, 10) : '';
    }
    const draftKey = 'maintenance-plan-draft';
    let editingPlan = false;
    let quickDate = null;
    let quickPlanId = '';
    let planLoading = false;
    // Tăng khi mở/đóng modal để bỏ qua phản hồi tải plan đã trở nên cũ.
    let planOpenVersion = 0;
    const comboRefresh = [];
    /**
     * Gắn ô tìm kiếm và danh sách lựa chọn vào một select có sẵn.
     * Với data-fill-input, ô text là giá trị người dùng có thể nhập tự do;
     * select chỉ cung cấp gợi ý. Với select thông thường, select vẫn giữ value
     * gửi cho form và ô text chỉ dùng để lọc/hiển thị lựa chọn.
     * comboRefresh đồng bộ nhãn khi form được reset hoặc điền bằng JavaScript.
     * @param {HTMLSelectElement} select Danh sách gốc được render từ server.
     */
    function searchableSelect(select) {
        const editable = select.dataset.fillInput && document.getElementById(select.dataset.fillInput);
        const wrapper = document.createElement('div');
        wrapper.className = 'maintenance-combo';
        const input = editable || document.createElement('input');
        if (!editable) { input.className = 'form-control'; input.autocomplete = 'off'; }
        select.before(wrapper);
        wrapper.append(input, select);
        select.classList.add('maintenance-combo-native');
        select.tabIndex = -1;
        const list = document.createElement('div');
        list.className = 'maintenance-combo-list';
        list.hidden = true;
        list.setAttribute('role', 'listbox');
        wrapper.append(list);
        input.setAttribute('role', 'combobox');
        input.setAttribute('aria-autocomplete', 'list');
        input.setAttribute('aria-expanded', 'false');
        const sync = () => {
            if (!editable && select.selectedIndex >= 0) input.value = select.selectedOptions[0]?.textContent.trim() || '';
        };
        if (!editable) comboRefresh.push(sync);
        let active = -1;
        // Tạo lại các lựa chọn theo chuỗi tìm kiếm, không phân biệt chữ hoa.
        function render(filter = '') {
            list.replaceChildren();
            const text = filter.trim().toLocaleLowerCase();
            for (const option of select.options) {
                if (option.disabled || (editable && !option.value) || !option.textContent.toLocaleLowerCase().includes(text)) continue;
                const item = document.createElement('button');
                item.type = 'button'; item.className = 'maintenance-combo-option';
                item.setAttribute('role', 'option'); item.textContent = option.textContent.trim();
                item.title = item.textContent;
                item.setAttribute('aria-selected', String(!editable && option.selected));
                item.addEventListener('mousedown', (event) => event.preventDefault());
                item.addEventListener('click', () => {
                    if (editable) { input.value = option.value; input.dispatchEvent(new Event('input', { bubbles: true })); }
                    else { select.value = option.value; sync(); select.dispatchEvent(new Event('change', { bubbles: true })); }
                    close(); input.focus();
                });
                list.append(item);
            }
            active = -1; list.hidden = false; input.setAttribute('aria-expanded', 'true');
        }
        function close() { list.hidden = true; input.setAttribute('aria-expanded', 'false'); if (!editable) sync(); }
        input.addEventListener('focus', () => render());
        input.addEventListener('click', () => { if (list.hidden) render(); });
        input.addEventListener('input', () => { if (!editable) select.value = ''; render(input.value); });
        // Giữ focus trên ô nhập khi di chuyển bằng phím, Enter chọn, Escape đóng.
        input.addEventListener('keydown', (event) => {
            const items = [...list.querySelectorAll('button')];
            if (event.key === 'Escape') { close(); return; }
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault(); if (list.hidden) render();
                const options = [...list.querySelectorAll('button')];
                if (!options.length) return;
                active = (active + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
                options.forEach((item, i) => item.classList.toggle('is-active', i === active));
                options[active].scrollIntoView({ block: 'nearest' });
            } else if (event.key === 'Enter' && !list.hidden && active >= 0 && items[active]) { event.preventDefault(); items[active].click(); }
        });
        input.addEventListener('blur', () => window.setTimeout(close, 150));
        select.addEventListener('invalid', () => input.focus());
        sync();
    }
    planForm?.querySelectorAll('[data-fill-input], select[name="machineId"], select[name="teamId"]').forEach(searchableSelect);
    window.addEventListener('app-language-change', () => comboRefresh.forEach((refresh) => refresh()));
    /** Lưu các trường và checklist chưa gửi; lỗi storage không chặn form. */
    function storeDraft() {
        if (editingPlan || planLoading || quickDate) return;
        const fields = {};
        for (const name of ['name', 'machineId', 'teamId', 'assigneeName', 'repeatWeeks', 'startWeek', 'endWeek']) fields[name] = planForm.elements[name].value;
        fields.steps = Array.from(checklist.querySelectorAll('input'), (input) => ({ id: input.dataset.itemId, title: input.value }));
        fields.isActive = document.getElementById('maintenanceSchedulePlanActive').checked;
        try { sessionStorage.setItem(draftKey, JSON.stringify(fields)); } catch (_) { /* storage may be unavailable */ }
    }
    planForm?.addEventListener('input', storeDraft);
    planForm?.addEventListener('change', storeDraft);
    planModal?.addEventListener('hide.bs.modal', () => { storeDraft(); planOpenVersion += 1; });
    planForm?.addEventListener('invalid', (event) => {
        const control = event.target;
        const message = control.matches('[data-step-title]')
            ? 'Enter a title for each checklist item.'
            : control.validationMessage;
        showMessage('maintenanceSchedulePlanMessage', message);
    }, true);
    // Mở form mới từ bản nháp hoặc tải plan cần sửa. Không cho lưu trong lúc tải.
    matrix?.addEventListener('dblclick', (event) => {
        const cell = event.target.closest('[data-quick-start]');
        if (cell) bootstrap.Modal.getOrCreateInstance(planModal).show(cell);
    });
    matrix?.addEventListener('click', (event) => {
        const plan = event.target.closest('.maintenance-edit-plan');
        if (plan) bootstrap.Modal.getOrCreateInstance(planModal).show(plan);
    });
    planModal?.addEventListener('show.bs.modal', async (event) => {
        const trigger = event.relatedTarget;
        quickDate = trigger?.dataset.quickStart || null;
        quickPlanId = quickDate ? trigger.dataset.planId || '' : '';
        document.getElementById('maintenanceScheduleFields').hidden = Boolean(quickDate);
        document.getElementById('maintenanceSchedulePlanDetails').disabled = Boolean(quickDate);
        const version = ++planOpenVersion;
        editingPlan = Boolean(trigger?.classList.contains('maintenance-edit-plan'));
        planLoading = editingPlan || Boolean(quickDate);
        const submit = planForm.querySelector('[type="submit"]');
        submit.textContent = quickDate ? 'Add to plan' : 'Save plan';
        const deleteButton = planForm.querySelector('[data-delete-current-plan]');
        deleteButton.classList.add('d-none');
        deleteButton.removeAttribute('data-delete-plan-id');
        deleteButton.removeAttribute('data-delete-plan-name');
        submit.disabled = planLoading;
        planForm.reset();
        checklist.replaceChildren();
        comboRefresh.forEach((refresh) => refresh());
        showMessage('maintenanceSchedulePlanMessage', '');
        planForm.elements.id.value = '';
        document.getElementById('maintenanceSchedulePlanTitle').textContent = 'New plan';
        document.getElementById('maintenanceSchedulePlanActive').checked = true;
        planForm.elements.startWeek.value = weekValue(root.dataset.today);
        if (quickDate) {
            planForm.elements.startWeek.value = weekValue(quickDate);
            planForm.elements.endWeek.value = weekValue(quickDate);
            planForm.elements.repeatWeeks.value = 1;
            document.getElementById('maintenanceSchedulePlanTitle').textContent = 'Add week - ' + weekValue(quickDate);
            comboRefresh.forEach((refresh) => refresh());
            try {
                const { plan } = await request(`/planning/api/maintenance-schedule/plans/${encodeURIComponent(quickPlanId)}`);
                if (version !== planOpenVersion) return;
                planForm.elements.name.value = plan.name;
                planForm.elements.machineId.value = plan.machine_id ?? '';
                planForm.elements.teamId.value = plan.team_id;
                planForm.elements.assigneeName.value = plan.assignee_name || '';
                document.getElementById('maintenanceSchedulePlanActive').checked = plan.is_active;
                (plan.steps || []).forEach((step) => addChecklistItem(step.title));
                comboRefresh.forEach((refresh) => refresh());
                submit.disabled = false;
            } catch (error) {
                if (version === planOpenVersion) showMessage('maintenanceSchedulePlanMessage', error.message);
            } finally {
                if (version === planOpenVersion) planLoading = false;
            }
            return;
        }
        if (!editingPlan) {
            let draft;
            try { draft = JSON.parse(sessionStorage.getItem(draftKey) || 'null'); } catch (_) { draft = null; }
            if (draft) {
                for (const name of ['name', 'machineId', 'teamId', 'assigneeName', 'repeatWeeks', 'startWeek', 'endWeek']) if (draft[name] != null) planForm.elements[name].value = draft[name];
                document.getElementById('maintenanceSchedulePlanActive').checked = draft.isActive !== false;
                (draft.steps || []).forEach((step) => addChecklistItem(step.title, step.id));
                comboRefresh.forEach((refresh) => refresh());
            }
            return;
        }

        const button = trigger;
        button.disabled = true;
        try {
            const { plan } = await request(`/planning/api/maintenance-schedule/plans/${encodeURIComponent(button.dataset.planId)}`);
            if (version !== planOpenVersion) return;
            planForm.elements.id.value = plan.id;
            planForm.elements.name.value = plan.name;
            planForm.elements.machineId.value = plan.machine_id ?? '';
            planForm.elements.teamId.value = plan.team_id;
            planForm.elements.assigneeName.value = plan.assignee_name || '';
            planForm.elements.repeatWeeks.value = plan.repeat_weeks;
            planForm.elements.startWeek.value = weekValue(plan.start_week);
            planForm.elements.endWeek.value = plan.end_week ? weekValue(plan.end_week) : '';
            (plan.steps || []).forEach((step) => addChecklistItem(step.title, step.id));
            document.getElementById('maintenanceSchedulePlanActive').checked = plan.is_active;
            document.getElementById('maintenanceSchedulePlanTitle').textContent = `Edit plan · ${plan.machine_code || plan.name}`;
            deleteButton.dataset.deletePlanId = plan.id;
            deleteButton.dataset.deletePlanName = plan.name;
            deleteButton.classList.remove('d-none');
            comboRefresh.forEach((refresh) => refresh());
        } catch (error) {
            showMessage('maintenanceSchedulePlanMessage', error.message);
        } finally {
            button.disabled = false;
            if (version === planOpenVersion) { planLoading = false; submit.disabled = !planForm.elements.id.value; }
        }
    });

    // POST tạo plan mới; PATCH cập nhật plan có ID. Server kiểm tra dữ liệu.
    planForm?.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (planLoading || (editingPlan && !planForm.elements.id.value)) return;
        showMessage('maintenanceSchedulePlanMessage', '');
        const button = planForm.querySelector('[type="submit"]');
        button.disabled = true;
        const id = planForm.elements.id.value;
        if (quickDate) {
            try {
                await request(`/planning/api/maintenance-schedule/plans/${encodeURIComponent(quickPlanId)}/occurrences`, {
                    method: 'POST', body: JSON.stringify({ weekStart: quickDate })
                });
                window.location.reload();
            } catch (error) {
                showMessage('maintenanceSchedulePlanMessage', error.message);
                button.disabled = false;
            }
            return;
        }
        const body = {
            name: planForm.elements.name.value,
            machineId: planForm.elements.machineId.value,
            teamId: planForm.elements.teamId.value,
            assigneeName: planForm.elements.assigneeName.value,
            repeatWeeks: planForm.elements.repeatWeeks.value,
            startWeek: weekMonday(planForm.elements.startWeek.value),
            endWeek: planForm.elements.endWeek.value ? weekMonday(planForm.elements.endWeek.value) : null,
            isActive: document.getElementById('maintenanceSchedulePlanActive').checked,
            steps: Array.from(checklist.querySelectorAll('input'), (input) => ({ id: input.dataset.itemId, title: input.value }))

        };
        try {
            await request(`/planning/api/maintenance-schedule/plans${id ? `/${encodeURIComponent(id)}` : ''}`, {
                method: id ? 'PATCH' : 'POST', body: JSON.stringify(body)
            });
            if (!id) { try { sessionStorage.removeItem(draftKey); } catch (_) { /* storage may be unavailable */ } }
            window.location.reload();
        } catch (error) {
            showMessage('maintenanceSchedulePlanMessage', error.message);
            button.disabled = false;
        }
    });

    document.getElementById('maintenanceWeekJobsModal')?.addEventListener('show.bs.modal', (event) => {
        const trigger = event.relatedTarget;
        let occurrences = [];
        try { occurrences = JSON.parse(trigger?.dataset.occurrences || '[]'); } catch { /* ignore invalid data */ }
        document.getElementById('maintenanceWeekJobsTitle').textContent = (trigger?.dataset.week || 'Week') + ' - Maintenance jobs';
        document.getElementById('maintenanceWeekJobsList').replaceChildren(...occurrences.map((occurrence) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'maintenance-week-job';
            button.dataset.bsToggle = 'modal';
            button.dataset.bsTarget = '#maintenanceScheduleOccurrenceModal';
            button.dataset.occurrence = JSON.stringify(occurrence);
            const name = document.createElement('strong');
            name.textContent = weekValue(occurrence.week_start) + ' - ' + occurrence.plan_name;
            const status = document.createElement('span');
            status.textContent = String(occurrence.display_status || occurrence.status || '').replaceAll('_', ' ');
            button.append(name, status);
            return button;
        }));
    });

    function updateSkipReason() {
        document.getElementById('maintenanceScheduleSkipReasonWrap').classList.toggle('d-none', document.getElementById('maintenanceScheduleOccurrenceStatus').value !== 'skipped');
    }
    document.getElementById('maintenanceScheduleOccurrenceStatus')?.addEventListener('change', updateSkipReason);
    document.querySelector('[data-record-late-completion]')?.addEventListener('click', () => {
        occurrenceForm.dataset.lateCompletion = 'true';
        document.getElementById('maintenanceScheduleLateNotice').hidden = true;
        document.getElementById('maintenanceScheduleOccurrenceStatus').value = 'completed';
        document.getElementById('maintenanceScheduleSkipReason').disabled = false;
        occurrenceForm.querySelector('[type="submit"]').disabled = false;
        updateSkipReason();
    });
    occurrenceModal?.addEventListener('show.bs.modal', (event) => {
        occurrenceForm.reset();
        showMessage('maintenanceScheduleOccurrenceMessage', '');
        let occurrence;
        try { occurrence = JSON.parse(event.relatedTarget?.dataset.occurrence || '{}'); } catch { occurrence = {}; }
        occurrenceForm.elements.id.value = occurrence.id || '';
        const title = document.getElementById('maintenanceScheduleOccurrenceTitle');
        const lateStatus = document.getElementById('maintenanceScheduleLateStatus');
        title.replaceChildren(document.createTextNode([occurrence.machine_code, occurrence.machine_name].filter(Boolean).join(' - ') || occurrence.plan_name || 'Maintenance plan'), lateStatus);
        lateStatus.hidden = !occurrence.completed_late;
        const metadata = [
            ['Plan', occurrence.plan_name || '-'],
            ['Week', occurrence.week_start ? weekValue(occurrence.week_start) : '-'],
            ['Team', occurrence.team_name || '-'],
            ['Technician', occurrence.assignee_name || 'Unassigned']
        ];
        document.getElementById('maintenanceScheduleOccurrenceMeta').replaceChildren(...metadata.map(([label, value], index) => {
            const field = document.createElement('div');
            const term = document.createElement('dt');
            const detail = document.createElement('dd');
            term.textContent = label;
            detail.textContent = value;
            if (index === 0) {
                field.className = 'maintenance-occurrence-plan';
                detail.title = value;
            }
            field.append(term, detail);
            return field;
        }));
        const items = occurrence.steps || [];
        document.getElementById('maintenanceOccurrenceChecklist').replaceChildren(...items.map((item) => {
            const li = document.createElement('li');
            li.textContent = item.title;
            return li;
        }));
        document.getElementById('maintenanceOccurrenceChecklistEmpty').hidden = items.length > 0;
        occurrenceForm.dataset.lateCompletion = 'false';
        const status = document.getElementById('maintenanceScheduleOccurrenceStatus');
        status.value = occurrence.status === 'scheduled' ? 'in_progress' : occurrence.status || 'in_progress';
        document.getElementById('maintenanceScheduleSkipReason').value = occurrence.skip_reason || '';
        const past = String(occurrence.week_start || '') < weekMonday(weekValue(root.dataset.today));
        const closed = ['completed', 'skipped'].includes(occurrence.status);
        status.disabled = past || closed;
        document.getElementById('maintenanceScheduleSkipReason').disabled = past || closed;
        occurrenceForm.querySelector('[type="submit"]').disabled = past || closed;
        document.getElementById('maintenanceScheduleLateNotice').hidden = !past || closed;
        updateSkipReason();
    });
    occurrenceForm?.addEventListener('submit', async (event) => {
        event.preventDefault();
        showMessage('maintenanceScheduleOccurrenceMessage', '');
        const button = occurrenceForm.querySelector('[type="submit"]');
        button.disabled = true;
        try {
            await request(`/planning/api/maintenance-schedule/occurrences/${encodeURIComponent(occurrenceForm.elements.id.value)}`, {
                method: 'PATCH', body: JSON.stringify({
                    status: document.getElementById('maintenanceScheduleOccurrenceStatus').value,
                    skipReason: document.getElementById('maintenanceScheduleSkipReason').value,
                    lateCompletion: occurrenceForm.dataset.lateCompletion === 'true'
                })
            });
            window.location.reload();
        } catch (error) {
            showMessage('maintenanceScheduleOccurrenceMessage', error.message);
            button.disabled = false;
        }
    });
})();

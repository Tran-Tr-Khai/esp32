/**
 * Trang lịch bảo trì: điều hướng lịch, quản lý kế hoạch và ghi kết quả checklist.
 *
 * Dữ liệu ban đầu được render trong maintenance-schedule.hbs. Các thao tác ghi
 * dùng API /planning/api/maintenance-schedule; sau khi lưu thành công trang
 * được tải lại để đồng bộ lịch và số liệu. Script chỉ chạy trên trang có root
 * #maintenanceSchedulePage.
 *
 * Một plan là quy tắc lặp và checklist mẫu; occurrence là một công việc cụ thể
 * theo ngày, có checklist riêng và kết quả riêng. Không nhầm checklist mẫu với
 * checklist đã ghi cho từng occurrence.
 */
(() => {
    const root = document.getElementById('maintenanceSchedulePage');
    if (!root) return;

    const planForm = document.getElementById('maintenanceSchedulePlanForm');
    const occurrenceForm = document.getElementById('maintenanceScheduleOccurrenceForm');
    const planSteps = document.getElementById('maintenanceSchedulePlanSteps');
    const planStepTemplate = document.getElementById('maintenanceSchedulePlanStepTemplate');
    const planModal = document.getElementById('maintenanceSchedulePlanModal');
    const occurrenceModal = document.getElementById('maintenanceScheduleOccurrenceModal');
    const occurrenceProgress = document.getElementById('maintenanceScheduleOccurrenceProgress');
    const workPlansTable = root.querySelector('[data-work-plan-table]');
    const workPlanHeader = root.querySelector('[data-work-plan-header]');
    const workPlanSectionToggle = root.querySelector('[data-work-plan-section-toggle]');
    const workPlanPanel = root.querySelector('[data-work-plan-panel]');
    const workPlanCount = root.querySelector('[data-work-plan-count]');
    const clearWorkPlanFilter = root.querySelector('[data-clear-work-plan-filter]');
    const calendarForm = document.getElementById('maintenanceScheduleCalendarFilters');
    let pendingEvidenceUploads = 0;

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

    // Chọn tên thiết bị trên lịch để cuộn tới và lọc đúng plan trong Work to do.
    root.addEventListener('click', (event) => {
        const link = event.target.closest('[data-jump-to-work-plan]');
        if (!link) return;

        const planId = String(link.dataset.jumpToWorkPlan || '');
        const target = document.getElementById(`maintenancePlanWorkRow-${planId}`);
        const toggle = target?.querySelector('[data-plan-toggle]');
        if (!target || !toggle || !workPlanHeader) return;

        event.preventDefault();
        setWorkPlanSectionExpanded(true);
        setWorkPlanFilter(planId);
        if (toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
        target.classList.remove('is-jump-highlight');
        void target.offsetWidth;
        target.classList.add('is-jump-highlight');
        window.requestAnimationFrame(() => {
            workPlanHeader.focus({ preventScroll: true });
            workPlanHeader.scrollIntoView({
                behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
                block: 'start'
            });
        });
        window.setTimeout(() => target.classList.remove('is-jump-highlight'), 1800);
    });

    clearWorkPlanFilter?.addEventListener('click', () => {
        workPlansTable?.querySelectorAll('[data-plan-toggle][aria-expanded="true"]').forEach((button) => {
            setWorkPlanExpanded(button, false);
        });
        setWorkPlanFilter('');
    });

    workPlanSectionToggle?.addEventListener('click', () => {
        const isExpanded = workPlanSectionToggle.getAttribute('aria-expanded') === 'true';
        setWorkPlanSectionExpanded(!isExpanded);
    });

    // Các điều khiển tháng, ngày và nhóm gửi lại form GET để server dựng lịch.
    if (calendarForm) {
        const monthInput = calendarForm.elements.month;
        const dateInput = calendarForm.elements.date;
        const teamInput = calendarForm.elements.team;
        const submitCalendarFilters = () => calendarForm.requestSubmit();

        monthInput?.addEventListener('change', submitCalendarFilters);
        teamInput?.addEventListener('change', submitCalendarFilters);
        calendarForm.querySelectorAll('[data-calendar-nav]').forEach((button) => {
            button.addEventListener('click', () => {
                const [year, month, day] = root.dataset.selectedDate.split('-').map(Number);
                const nextMonth = new Date(Date.UTC(year, month - 1 + Number(button.dataset.calendarNav), 1));
                const lastDay = new Date(Date.UTC(nextMonth.getUTCFullYear(), nextMonth.getUTCMonth() + 1, 0)).getUTCDate();
                const nextDate = new Date(Date.UTC(nextMonth.getUTCFullYear(), nextMonth.getUTCMonth(), Math.min(day, lastDay)));
                const monthValue = `${nextMonth.getUTCFullYear()}-${String(nextMonth.getUTCMonth() + 1).padStart(2, '0')}`;
                monthInput.value = monthValue;
                dateInput.value = `${monthValue}-${String(nextDate.getUTCDate()).padStart(2, '0')}`;
                submitCalendarFilters();
            });
        });
        calendarForm.querySelector('[data-calendar-today]')?.addEventListener('click', () => {
            dateInput.value = root.dataset.today;
            monthInput.value = root.dataset.today.slice(0, 7);
            submitCalendarFilters();
        });
        document.querySelectorAll('[data-calendar-date]').forEach((button) => {
            button.addEventListener('click', () => {
                dateInput.value = button.dataset.calendarDate;
                monthInput.value = button.dataset.calendarDate.slice(0, 7);
                submitCalendarFilters();
            });
        });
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

    /** Tạo một dòng checklist chỉ đọc trong phần công việc cần làm. */
    function createWorkToDoStep(step, index) {
        const item = document.createElement('article');
        item.className = 'maintenance-work-to-do-item';
        const number = document.createElement('span');
        number.className = 'maintenance-work-to-do-number';
        number.textContent = String(index + 1).padStart(2, '0');

        const content = document.createElement('div');
        content.className = 'maintenance-work-to-do-content';
        const title = document.createElement('strong');
        title.textContent = step.title;
        content.append(title);
        if (step.instruction) {
            const instruction = document.createElement('p');
            instruction.textContent = step.instruction;
            content.append(instruction);
        }

        const type = document.createElement('span');
        type.className = 'maintenance-work-to-do-type';
        type.textContent = step.response_type === 'measurement'
            ? `Measure${step.unit ? ` · ${step.unit}` : ''}`
            : 'Check';
        const required = document.createElement('span');
        required.className = 'maintenance-work-to-do-required';
        required.textContent = step.is_required ? 'Required' : 'Optional';
        item.append(number, content, type, required);
        return item;
    }

    /** Mở hoặc thu gọn checklist chuẩn của một kế hoạch. */
    function setWorkPlanExpanded(button, expanded) {
        button.setAttribute('aria-expanded', String(expanded));
        button.textContent = expanded ? 'Hide checklist' : 'View checklist';
        const panel = document.getElementById(button.getAttribute('aria-controls'));
        if (panel) panel.hidden = !expanded;
    }

    /** Lọc bảng chỉ còn kế hoạch được chọn hoặc khôi phục toàn bộ kế hoạch. */
    function setWorkPlanFilter(planId) {
        if (!workPlansTable) return;
        const selectedPlanId = String(planId || '');
        workPlansTable.querySelectorAll('[data-plan-row]').forEach((row) => {
            row.hidden = Boolean(selectedPlanId && row.dataset.planId !== selectedPlanId);
        });
        workPlansTable.querySelectorAll('[data-plan-detail]').forEach((row) => {
            row.classList.toggle('is-filter-hidden', Boolean(selectedPlanId && row.dataset.planId !== selectedPlanId));
        });
        if (workPlanCount) {
            const total = Number(workPlanCount.dataset.total || 0);
            workPlanCount.textContent = selectedPlanId
                ? '1 plan shown'
                : `${total} active ${total === 1 ? 'plan' : 'plans'}`;
        }
        if (clearWorkPlanFilter) clearWorkPlanFilter.hidden = !selectedPlanId;
    }

    /** Hiện hoặc ẩn bảng kế hoạch theo trạng thái của nút tiêu đề. */
    function setWorkPlanSectionExpanded(expanded) {
        if (!workPlanSectionToggle || !workPlanPanel) return;
        workPlanSectionToggle.setAttribute('aria-expanded', String(expanded));
        workPlanPanel.hidden = !expanded;
    }

    // Checklist mẫu chỉ tải khi mở lần đầu; data-loading ngăn hai request đồng thời.
    workPlansTable?.addEventListener('click', async (event) => {
        const button = event.target.closest('[data-plan-toggle]');
        if (!button || !workPlansTable.contains(button)) return;

        const isExpanded = button.getAttribute('aria-expanded') === 'true';
        workPlansTable.querySelectorAll('[data-plan-toggle][aria-expanded="true"]').forEach((openButton) => {
            if (openButton !== button) setWorkPlanExpanded(openButton, false);
        });
        setWorkPlanExpanded(button, !isExpanded);
        if (isExpanded) return;

        const panel = document.getElementById(button.getAttribute('aria-controls'));
        if (!panel || panel.dataset.loaded === 'true' || panel.dataset.loading === 'true') return;
        const instructions = panel.querySelector('[data-work-instructions]');
        const steps = panel.querySelector('[data-work-steps]');
        const message = panel.querySelector('[data-work-message]');
        message.textContent = 'Loading checklist…';
        panel.dataset.loading = 'true';
        try {
            const { plan } = await request(`/planning/api/maintenance-schedule/plans/${encodeURIComponent(button.dataset.planId)}`);
            instructions.textContent = plan.instructions || '';
            instructions.hidden = !plan.instructions;
            steps.replaceChildren(...(plan.steps || []).map(createWorkToDoStep));
            message.textContent = plan.steps?.length ? '' : 'This plan has no checklist items yet.';
            panel.dataset.loaded = 'true';
        } catch (error) {
            message.textContent = error.message;
        } finally {
            panel.dataset.loading = 'false';
        }
    });

    /** Thêm một mục checklist vào biểu mẫu tạo hoặc sửa kế hoạch. */
    function addPlanStep(step = {}) {
        const row = planStepTemplate.content.firstElementChild.cloneNode(true);
        row.querySelector('[data-step-title]').value = step.title || '';
        row.querySelector('[data-step-type]').value = step.response_type || step.responseType || 'check';
        row.querySelector('[data-step-unit]').value = step.unit || '';
        row.querySelector('[data-step-required]').checked = step.is_required ?? step.isRequired ?? true;
        row.querySelector('[data-step-instruction]').value = step.instruction || '';
        updateStepType(row);
        planSteps.append(row);
        return row;
    }

    /** Cập nhật trường đơn vị đo theo loại mục checklist được chọn. */
    function updateStepType(row) {
        const type = row.querySelector('[data-step-type]').value;
        const unit = row.querySelector('[data-step-unit]');
        unit.classList.toggle('d-none', type !== 'measurement');
        unit.required = type === 'measurement';
    }

    document.querySelector('[data-add-plan-step]')?.addEventListener('click', () => addPlanStep());
    planSteps?.addEventListener('change', (event) => {
        if (event.target.matches('[data-step-type]')) updateStepType(event.target.closest('.maintenance-plan-step-row'));
    });
    planSteps?.addEventListener('click', (event) => {
        const remove = event.target.closest('[data-remove-plan-step]');
        if (!remove) return;
        remove.closest('.maintenance-plan-step-row').remove();
    });

    // Form plan: bản nháp tạo mới chỉ lưu trong sessionStorage của tab hiện tại.
    // Plan đang sửa được tải từ server; không ghi đè bản nháp tạo mới.
    const frequency = document.getElementById('maintenanceScheduleFrequency');
    const frequencyUnit = document.getElementById('maintenanceScheduleIntervalUnit');
    const draftKey = 'maintenance-plan-draft';
    let editingPlan = false;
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
        const sync = () => { if (!editable) input.value = select.selectedOptions[0]?.textContent.trim() || ''; };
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
    planForm?.querySelectorAll('[data-fill-input], select[name="machineId"], select[name="teamId"], select[name="frequency"]').forEach(searchableSelect);
    /** Lưu các trường và checklist chưa gửi; lỗi storage không chặn form. */
    function storeDraft() {
        if (editingPlan || planLoading) return;
        const fields = {};
        for (const name of ['name', 'machineId', 'teamId', 'assigneeName', 'frequency', 'intervalCount', 'startDate', 'endDate', 'instructions']) fields[name] = planForm.elements[name].value;
        fields.isActive = document.getElementById('maintenanceSchedulePlanActive').checked;
        fields.steps = Array.from(planSteps.querySelectorAll('.maintenance-plan-step-row'), (row) => ({
            title: row.querySelector('[data-step-title]').value, responseType: row.querySelector('[data-step-type]').value,
            unit: row.querySelector('[data-step-unit]').value, instruction: row.querySelector('[data-step-instruction]').value,
            isRequired: row.querySelector('[data-step-required]').checked
        }));
        try { sessionStorage.setItem(draftKey, JSON.stringify(fields)); } catch (_) { /* storage may be unavailable */ }
    }
    planForm?.addEventListener('input', storeDraft);
    planForm?.addEventListener('change', storeDraft);
    planForm?.addEventListener('click', (event) => {
        if (event.target.closest('[data-add-plan-step], [data-remove-plan-step]')) queueMicrotask(storeDraft);
    });
    planModal?.addEventListener('hide.bs.modal', () => { storeDraft(); planOpenVersion += 1; });
    planForm?.addEventListener('invalid', (event) => {
        const control = event.target;
        const message = control.matches('[data-step-title]')
            ? 'Enter a title for each checklist item.'
            : control.validationMessage;
        showMessage('maintenanceSchedulePlanMessage', message);
    }, true);
    frequency?.addEventListener('change', () => {
        const labels = { daily: 'day(s)', weekly: 'week(s)', monthly: 'month(s)', quarterly: 'quarter(s)', semiannual: '6-month period(s)', annual: 'year(s)' };
        frequencyUnit.textContent = labels[frequency.value] || 'period(s)';
    });

    // Mở form mới từ bản nháp hoặc tải plan cần sửa. Không cho lưu trong lúc tải.
    planModal?.addEventListener('show.bs.modal', async (event) => {
        const trigger = event.relatedTarget;
        const version = ++planOpenVersion;
        editingPlan = Boolean(trigger?.classList.contains('maintenance-edit-plan'));
        planLoading = editingPlan;
        const submit = planForm.querySelector('[type="submit"]');
        submit.disabled = editingPlan;
        planForm.reset();
        comboRefresh.forEach((refresh) => refresh());
        planSteps.replaceChildren();
        showMessage('maintenanceSchedulePlanMessage', '');
        planForm.elements.id.value = '';
        document.getElementById('maintenanceSchedulePlanTitle').textContent = 'New plan';
        document.getElementById('maintenanceSchedulePlanActive').checked = true;
        document.getElementById('maintenanceScheduleStartDate').value = root.dataset.today;
        frequency.dispatchEvent(new Event('change'));
        if (!editingPlan) {
            let draft;
            try { draft = JSON.parse(sessionStorage.getItem(draftKey) || 'null'); } catch (_) { draft = null; }
            if (draft) {
                for (const name of ['name', 'machineId', 'teamId', 'assigneeName', 'frequency', 'intervalCount', 'startDate', 'endDate', 'instructions']) if (draft[name] != null) planForm.elements[name].value = draft[name];
                document.getElementById('maintenanceSchedulePlanActive').checked = draft.isActive !== false;
                for (const step of draft.steps || []) addPlanStep(step);
                frequency.dispatchEvent(new Event('change'));
                comboRefresh.forEach((refresh) => refresh());
            } else addPlanStep();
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
            planForm.elements.frequency.value = plan.frequency;
            planForm.elements.intervalCount.value = plan.interval_count;
            planForm.elements.startDate.value = String(plan.start_date).slice(0, 10);
            planForm.elements.endDate.value = plan.end_date ? String(plan.end_date).slice(0, 10) : '';
            planForm.elements.instructions.value = plan.instructions || '';
            document.getElementById('maintenanceSchedulePlanActive').checked = plan.is_active;
            document.getElementById('maintenanceSchedulePlanTitle').textContent = `Edit plan · ${plan.machine_code || plan.name}`;
            frequency.dispatchEvent(new Event('change'));
            comboRefresh.forEach((refresh) => refresh());
            planSteps.replaceChildren();
            for (const step of plan.steps) addPlanStep(step);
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
        const body = {
            name: planForm.elements.name.value,
            machineId: planForm.elements.machineId.value,
            teamId: planForm.elements.teamId.value,
            assigneeName: planForm.elements.assigneeName.value,
            frequency: planForm.elements.frequency.value,
            intervalCount: planForm.elements.intervalCount.value,
            startDate: planForm.elements.startDate.value,
            endDate: planForm.elements.endDate.value,
            instructions: planForm.elements.instructions.value,
            isActive: document.getElementById('maintenanceSchedulePlanActive').checked,
            steps: Array.from(planSteps.querySelectorAll('.maintenance-plan-step-row'), (row) => ({
                title: row.querySelector('[data-step-title]').value,
                responseType: row.querySelector('[data-step-type]').value,
                unit: row.querySelector('[data-step-unit]').value,
                instruction: row.querySelector('[data-step-instruction]').value,
                isRequired: row.querySelector('[data-step-required]').checked
            }))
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

    /** Tạo một trường nhập kết quả cho checklist của công việc bảo trì. */
    function createOccurrenceField(labelText, control) {
        const field = document.createElement('label');
        field.className = 'maintenance-occurrence-field';
        const label = document.createElement('span');
        label.className = 'form-label';
        label.textContent = labelText;
        field.append(label, control);
        return field;
    }

    /** Dựng biểu mẫu nhập kết quả cho một mục checklist của công việc. */
    function addOccurrenceStep(step) {
        const card = document.createElement('div');
        card.className = 'maintenance-occurrence-step';
        card.dataset.stepId = step.id;
        card.dataset.required = String(Boolean(step.required));

        const header = document.createElement('div');
        header.className = 'maintenance-occurrence-step-header';
        const titleBlock = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = step.title;
        titleBlock.append(title);
        if (step.instruction) {
            const instruction = document.createElement('p');
            instruction.textContent = step.instruction;
            titleBlock.append(instruction);
        }
        const requirement = document.createElement('span');
        requirement.className = 'maintenance-occurrence-requirement';
        requirement.textContent = step.required ? 'Required' : 'Optional';
        const evidence = createChecklistEvidence(step);
        const stepActions = document.createElement('div');
        stepActions.className = 'maintenance-occurrence-step-actions';
        stepActions.append(requirement, evidence.uploadButton, evidence.count);
        header.append(titleBlock, stepActions);

        const controls = document.createElement('div');
        controls.className = 'maintenance-occurrence-step-controls';
        const result = document.createElement('select');
        result.className = 'form-select form-select-sm';
        result.dataset.stepResult = '';
        for (const [value, label] of [['pending', 'Not checked'], ['pass', 'Pass'], ['fail', 'Fail'], ['na', 'N/A']]) {
            const option = document.createElement('option');
            option.value = value;
            option.textContent = label;
            result.append(option);
        }
        result.value = step.result || 'pending';

        const measurement = document.createElement('input');
        measurement.className = 'form-control form-control-sm';
        measurement.type = 'number';
        measurement.step = 'any';
        measurement.dataset.stepMeasurement = '';
        const hasMeasurement = step.responseType === 'measurement';
        measurement.dataset.measurementEnabled = String(hasMeasurement);
        measurement.value = hasMeasurement ? (step.measuredValue ?? '') : '';
        measurement.placeholder = hasMeasurement
            ? (step.unit ? `Enter ${step.unit}` : 'Enter a value')
            : 'Not applicable';
        measurement.disabled = !hasMeasurement;
        const measurementField = createOccurrenceField(step.unit ? `Measurement (${step.unit})` : 'Measurement', measurement);
        measurementField.classList.toggle('is-not-applicable', !hasMeasurement);

        const note = document.createElement('textarea');
        note.className = 'form-control form-control-sm';
        note.rows = 2;
        note.maxLength = 1000;
        note.dataset.stepNote = '';
        note.value = step.note || '';
        note.placeholder = 'Describe the result or finding';
        controls.append(
            createOccurrenceField('Result', result),
            measurementField,
            createOccurrenceField('Note or finding', note)
        );
        card.append(header, controls, evidence.section, evidence.input);
        updateChecklistEvidenceControls(evidence.section);
        return card;
    }

    /** Dựng nút tải ảnh cùng hàng tiêu đề và thư viện ảnh cho một mục checklist. */
    function createChecklistEvidence(step) {
        const section = document.createElement('section');
        section.className = 'maintenance-checklist-evidence';
        section.dataset.checklistEvidence = '';

        const uploadButton = document.createElement('button');
        uploadButton.className = 'btn btn-sm btn-light';
        uploadButton.type = 'button';
        uploadButton.dataset.addChecklistEvidence = '';
        uploadButton.textContent = 'Add image';

        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/jpeg,image/png,image/webp';
        input.multiple = true;
        input.hidden = true;
        input.dataset.checklistEvidenceInput = '';
        input.id = `maintenanceChecklistEvidenceInput-${step.id}`;
        input.setAttribute('aria-label', `Add images for ${step.title}`);
        uploadButton.setAttribute('aria-controls', input.id);

        const count = document.createElement('small');
        count.className = 'maintenance-checklist-evidence-count';
        count.dataset.checklistEvidenceCount = '';

        const gallery = document.createElement('div');
        gallery.className = 'maintenance-checklist-evidence-gallery';
        gallery.dataset.checklistEvidenceGallery = '';
        const status = document.createElement('small');
        status.className = 'maintenance-checklist-evidence-status';
        status.dataset.checklistEvidenceStatus = '';
        status.setAttribute('role', 'status');

        section.append(gallery, status);
        (step.evidence || []).forEach((evidence) => appendChecklistEvidence(section, evidence));
        section.hidden = section.querySelectorAll('[data-evidence-id]').length === 0;
        return { section, input, uploadButton, count };
    }

    /** Thêm ảnh đã lưu vào thư viện ảnh của mục checklist. */
    function appendChecklistEvidence(section, evidence) {
        const fileUrl = evidence.file_url || evidence.fileUrl;
        if (!fileUrl) return;
        const item = document.createElement('div');
        item.className = 'maintenance-checklist-evidence-item';
        item.dataset.evidenceId = evidence.id;

        const link = document.createElement('a');
        link.href = fileUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.title = evidence.file_name || evidence.fileName || 'Open photo evidence';
        const image = document.createElement('img');
        image.src = fileUrl;
        image.alt = evidence.file_name || evidence.fileName || 'Checklist photo evidence';
        image.loading = 'lazy';
        link.append(image);

        const remove = document.createElement('button');
        remove.className = 'maintenance-checklist-evidence-remove';
        remove.type = 'button';
        remove.dataset.removeChecklistEvidence = '';
        remove.setAttribute('aria-label', `Remove ${image.alt}`);
        remove.textContent = '×';
        item.append(link, remove);
        section.querySelector('[data-checklist-evidence-gallery]').append(item);
    }

    /** Cập nhật giới hạn số ảnh và trạng thái nút tải ảnh. */
    function updateChecklistEvidenceControls(section) {
        const count = section.querySelectorAll('[data-evidence-id]').length;
        const card = section.closest('.maintenance-occurrence-step');
        const button = card?.querySelector('[data-add-checklist-evidence]');
        if (button) button.disabled = count >= 5;
        const countLabel = card?.querySelector('[data-checklist-evidence-count]');
        if (countLabel) countLabel.textContent = `${count}/5`;
        const status = section.querySelector('[data-checklist-evidence-status]');
        section.hidden = count === 0 && !status.textContent.trim();
    }

    // Ảnh được tải/xóa riêng qua API; việc lưu checklist chờ các lượt tải kết thúc.
    const occurrenceSteps = document.getElementById('maintenanceScheduleOccurrenceSteps');
    occurrenceSteps?.addEventListener('click', async (event) => {
        const addButton = event.target.closest('[data-add-checklist-evidence]');
        if (addButton) {
            addButton.closest('.maintenance-occurrence-step')?.querySelector('[data-checklist-evidence-input]')?.click();
            return;
        }

        const removeButton = event.target.closest('[data-remove-checklist-evidence]');
        if (!removeButton) return;
        const item = removeButton.closest('[data-evidence-id]');
        const card = removeButton.closest('.maintenance-occurrence-step');
        const section = removeButton.closest('[data-checklist-evidence]');
        const jobId = occurrenceForm.elements.id.value;
        if (!item || !card || !section || !jobId) return;
        removeButton.disabled = true;
        section.querySelector('[data-checklist-evidence-status]').textContent = '';
        try {
            await request(`/planning/api/maintenance-schedule/occurrences/${encodeURIComponent(jobId)}/checklist-items/${encodeURIComponent(card.dataset.stepId)}/evidence/${encodeURIComponent(item.dataset.evidenceId)}`, {
                method: 'DELETE',
                body: JSON.stringify({ lateCompletion: occurrenceForm.dataset.lateCompletion === 'true' })
            });
            item.remove();
            updateChecklistEvidenceControls(section);
        } catch (error) {
            section.querySelector('[data-checklist-evidence-status]').textContent = error.message;
            removeButton.disabled = false;
        }
    });

    occurrenceSteps?.addEventListener('change', async (event) => {
        const input = event.target.closest('[data-checklist-evidence-input]');
        if (!input || !input.files?.length) return;
        const section = input.closest('[data-checklist-evidence]');
        const card = input.closest('.maintenance-occurrence-step');
        const jobId = occurrenceForm.elements.id.value;
        const submitButton = occurrenceForm.querySelector('[type="submit"]');
        if (!section || !card || !jobId) return;

        const files = Array.from(input.files);
        const currentCount = section.querySelectorAll('[data-evidence-id]').length;
        if (files.length > 5 - currentCount) {
            section.hidden = false;
            section.querySelector('[data-checklist-evidence-status]').textContent = 'Each checklist item can have up to 5 photos.';
            input.value = '';
            return;
        }
        if (files.some((file) => file.size > 10 * 1024 * 1024)) {
            section.hidden = false;
            section.querySelector('[data-checklist-evidence-status]').textContent = 'Each photo must be 10 MB or smaller.';
            input.value = '';
            return;
        }
        input.disabled = true;
        section.hidden = false;
        section.querySelector('[data-checklist-evidence-status]').textContent = 'Uploading image…';
        pendingEvidenceUploads += 1;
        if (submitButton) submitButton.disabled = true;
        try {
            for (const file of files) {
                const formData = new FormData();
                formData.append('image', file);
                formData.append('lateCompletion', occurrenceForm.dataset.lateCompletion === 'true' ? 'true' : 'false');
                const response = await fetch(
                    `/planning/api/maintenance-schedule/occurrences/${encodeURIComponent(jobId)}/checklist-items/${encodeURIComponent(card.dataset.stepId)}/evidence`,
                    { method: 'POST', credentials: 'same-origin', headers: { Accept: 'application/json' }, body: formData }
                );
                const data = await response.json().catch(() => ({}));
                if (!response.ok) throw new Error(data.message || `Upload failed (${response.status})`);
                appendChecklistEvidence(section, data.evidence);
            }
            section.querySelector('[data-checklist-evidence-status]').textContent = '';
        } catch (error) {
            section.querySelector('[data-checklist-evidence-status]').textContent = error.message;
        } finally {
            input.value = '';
            input.disabled = false;
            pendingEvidenceUploads = Math.max(0, pendingEvidenceUploads - 1);
            if (submitButton && pendingEvidenceUploads === 0) submitButton.disabled = false;
        }
    });

    /** Chỉ hiện trường lý do khi người dùng chọn bỏ qua công việc. */
    function updateSkipReason() {
        const isSkipped = document.getElementById('maintenanceScheduleOccurrenceStatus').value === 'skipped';
        document.getElementById('maintenanceScheduleSkipReasonWrap').classList.toggle('d-none', !isSkipped);
    }

    /** Khóa hoặc mở các trường checklist và ảnh bằng chứng. */
    function setOccurrenceReadOnly(readOnly) {
        const submitButton = occurrenceForm.querySelector('[type="submit"]');
        occurrenceSteps.querySelectorAll('[data-step-result], [data-step-note], [data-remove-checklist-evidence], [data-checklist-evidence-input]')
            .forEach((control) => { control.disabled = readOnly; });
        occurrenceSteps.querySelectorAll('[data-add-checklist-evidence]').forEach((control) => {
            const count = control.closest('.maintenance-occurrence-step')?.querySelectorAll('[data-evidence-id]').length || 0;
            control.disabled = readOnly || count >= 5;
        });
        occurrenceSteps.querySelectorAll('[data-step-measurement]').forEach((control) => {
            control.disabled = readOnly || control.dataset.measurementEnabled !== 'true';
        });
        document.getElementById('maintenanceScheduleSkipReason').disabled = readOnly;
        submitButton.disabled = readOnly;
    }

    /** Hiển thị số mục đã ghi nhận và các mục bắt buộc còn thiếu của công việc hiện tại. */
    function updateOccurrenceProgress() {
        if (!occurrenceProgress || !occurrenceSteps) return;
        const cards = Array.from(occurrenceSteps.querySelectorAll('.maintenance-occurrence-step'));
        const total = cards.length;
        const recorded = cards.filter((card) => card.querySelector('[data-step-result]').value !== 'pending').length;
        const pendingRequired = cards.filter((card) => card.dataset.required === 'true'
            && card.querySelector('[data-step-result]').value === 'pending');
        const pendingOptional = cards.filter((card) => card.dataset.required !== 'true'
            && card.querySelector('[data-step-result]').value === 'pending');
        const failedWithoutNote = cards.some((card) => card.querySelector('[data-step-result]').value === 'fail'
            && !card.querySelector('[data-step-note]').value.trim());
        const percent = total ? Math.round((recorded / total) * 100) : 0;
        const label = occurrenceProgress.querySelector('[data-occurrence-progress-label]');
        const detail = occurrenceProgress.querySelector('[data-occurrence-progress-detail]');
        const bar = occurrenceProgress.querySelector('[role="progressbar"]');
        const fill = occurrenceProgress.querySelector('[data-occurrence-progress-fill]');

        label.textContent = `${recorded} / ${total} checks recorded`;
        if (!total) {
            detail.textContent = 'No checklist items.';
        } else if (pendingRequired.length) {
            detail.textContent = `${pendingRequired.length} required ${pendingRequired.length === 1 ? 'check remains' : 'checks remain'} before completion.`;
        } else if (failedWithoutNote) {
            detail.textContent = 'Add a note to each failed check before completion.';
        } else if (pendingOptional.length) {
            detail.textContent = `Required checks are recorded; ${pendingOptional.length} optional ${pendingOptional.length === 1 ? 'check remains' : 'checks remain'} unrecorded.`;
        } else {
            detail.textContent = 'All checklist items have a recorded result.';
        }
        bar.setAttribute('aria-valuenow', String(percent));
        bar.setAttribute('aria-valuetext', `${recorded} of ${total} checks recorded`);
        fill.style.width = `${percent}%`;
        occurrenceProgress.classList.toggle('has-required-pending', pendingRequired.length > 0);
    }

    document.getElementById('maintenanceScheduleOccurrenceStatus')?.addEventListener('change', updateSkipReason);
    document.querySelector('[data-record-late-completion]')?.addEventListener('click', () => {
        occurrenceForm.dataset.lateCompletion = 'true';
        const notice = document.getElementById('maintenanceScheduleLateNotice');
        notice.hidden = true;
        const statusField = document.getElementById('maintenanceScheduleOccurrenceStatus');
        statusField.value = 'completed';
        statusField.disabled = true;
        setOccurrenceReadOnly(false);
        const submitButton = occurrenceForm.querySelector('[type="submit"]');
        submitButton.textContent = 'Save late completion';
        updateSkipReason();
    });
    occurrenceSteps?.addEventListener('change', (event) => {
        if (event.target.matches('[data-step-result], [data-step-note]')) updateOccurrenceProgress();
    });
    // Dữ liệu occurrence được nhúng trong nút lịch khi server render trang.
    // Ngày quá hạn mặc định chỉ đọc; người dùng phải chọn luồng hoàn thành muộn.
    occurrenceModal?.addEventListener('show.bs.modal', (event) => {
        occurrenceForm.reset();
        showMessage('maintenanceScheduleOccurrenceMessage', '');
        const button = event.relatedTarget;
        let occurrence;
        try { occurrence = JSON.parse(button?.dataset.occurrence || '{}'); } catch { occurrence = {}; }
        occurrenceForm.elements.id.value = occurrence.id || '';
        const equipmentName = [occurrence.machine_code, occurrence.machine_name].filter(Boolean).join(' - ') || 'Equipment checklist';
        const title = document.getElementById('maintenanceScheduleOccurrenceTitle');
        const lateStatus = document.getElementById('maintenanceScheduleLateStatus');
        // Giữ lại span trạng thái: gán textContent trực tiếp sẽ xóa span này.
        title.replaceChildren(document.createTextNode(equipmentName), lateStatus);
        document.getElementById('maintenanceScheduleOccurrenceMeta').textContent = `Plan: ${occurrence.plan_name || '—'} · Due: ${occurrence.due_date || '—'} · Team: ${occurrence.team_name || '—'} · Technician: ${occurrence.assignee_name || 'Unassigned'}`;
        const statusField = document.getElementById('maintenanceScheduleOccurrenceStatus');
        lateStatus.hidden = !occurrence.completed_late;
        occurrenceForm.dataset.lateCompletion = 'false';
        const submitButton = occurrenceForm.querySelector('[type="submit"]');
        submitButton.textContent = 'Save checklist';
        const lateNotice = document.getElementById('maintenanceScheduleLateNotice');
        lateNotice.hidden = true;
        statusField.disabled = false;
        statusField.value = occurrence.status === 'scheduled' ? 'in_progress' : occurrence.status || 'in_progress';
        statusField.disabled = ['completed', 'skipped'].includes(occurrence.status);
        document.getElementById('maintenanceScheduleSkipReason').value = occurrence.skip_reason || '';
        const steps = document.getElementById('maintenanceScheduleOccurrenceSteps');
        steps.replaceChildren(...(occurrence.steps || []).map(addOccurrenceStep));
        updateOccurrenceProgress();
        if (occurrence.skip_reason) document.getElementById('maintenanceScheduleSkipReason').value = occurrence.skip_reason;
        const isPastDue = String(occurrence.due_date || '').slice(0, 10) < String(root.dataset.today || '');
        const isClosed = ['completed', 'skipped'].includes(occurrence.status);
        if (isPastDue) {
            statusField.disabled = true;
            if (isClosed) {
                setOccurrenceReadOnly(true);
            } else {
                lateNotice.hidden = false;
                setOccurrenceReadOnly(true);
            }
        } else {
            setOccurrenceReadOnly(false);
        }
        updateSkipReason();
    });

    // Chỉ gửi kết quả của occurrence hiện tại; checklist mẫu không bị thay đổi.
    occurrenceForm?.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (pendingEvidenceUploads > 0) return;
        showMessage('maintenanceScheduleOccurrenceMessage', '');
        const button = occurrenceForm.querySelector('[type="submit"]');
        button.disabled = true;
        const body = {
            status: document.getElementById('maintenanceScheduleOccurrenceStatus').value,
            skipReason: document.getElementById('maintenanceScheduleSkipReason').value,
            lateCompletion: occurrenceForm.dataset.lateCompletion === 'true',
            steps: Array.from(document.querySelectorAll('#maintenanceScheduleOccurrenceSteps .maintenance-occurrence-step'), (card) => ({
                id: card.dataset.stepId,
                result: card.querySelector('[data-step-result]').value,
                measuredValue: card.querySelector('[data-step-measurement]').value,
                note: card.querySelector('[data-step-note]').value
            }))
        };
        try {
            await request(`/planning/api/maintenance-schedule/occurrences/${encodeURIComponent(occurrenceForm.elements.id.value)}`, {
                method: 'PATCH', body: JSON.stringify(body)
            });
            window.location.reload();
        } catch (error) {
            showMessage('maintenanceScheduleOccurrenceMessage', error.message);
            button.disabled = false;
        }
    });
})();

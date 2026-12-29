(() => {
    const table = document.querySelector('.pm-annual-table');
    if (!table) return;

    const groupColors = [
        '#3978c5',
        '#d38a22',
        '#6f58b7',
        '#28876f',
        '#c34f58',
        '#258ca3',
        '#b24b88',
        '#728d32'
    ];
    for (const cell of table.querySelectorAll('[data-pm-group-color-key]')) {
        let hash = 0;
        for (const character of cell.dataset.pmGroupColorKey) {
            hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
        }
        cell.style.setProperty('--pm-annual-group-color', groupColors[hash % groupColors.length]);
    }

    const menu = document.querySelector('.pm-week-menu');
    const content = menu.querySelector('[data-pm-dialog-content]');
    const back = menu.querySelector('[data-week-back]');
    const heading = menu.querySelector('h2');
    let current;
    function filterRows(task) {
        const search = task.querySelector('[data-week-search]');
        if (!search) return;
        const query = search.value.trim().toUpperCase();
        const filter = task.querySelector('[data-week-filter]').value;
        let visible = 0;
        for (const row of task.querySelectorAll('[data-machine]')) {
            const done = row.querySelector('[data-state]').dataset.state === 'completed';
            row.hidden =
                !row.dataset.machine.toUpperCase().includes(query) ||
                (filter !== 'all' && (filter === 'done') !== done);
            if (!row.hidden) visible++;
        }
        task.querySelector('[data-week-empty]').hidden = visible > 0;
    }
    content.addEventListener('input', (event) => {
        if (event.target.matches('[data-week-search], [data-week-filter]'))
            filterRows(event.target.closest('details'));
    });
    content.addEventListener('click', (event) => {
        const button = event.target.closest('[data-week-machine]');
        if (!button) return;
        const row = button.closest('[data-machine]');
        const items = content.querySelector('[data-week-items]');
        const template = row.querySelector('template');
        current = {
            row,
            button,
            items,
            template,
            scroll: menu.scrollTop,
            title: heading.textContent
        };
        items.hidden = true;
        heading.textContent = row.dataset.machine;
        back.hidden = false;
        content.append(template.content);
        menu.scrollTop = 0;
        back.focus({ preventScroll: true });
        positionMenu();
    });
    content.addEventListener('pm-step-saved', (event) => {
        if (!current) return;
        const task = current.row.closest('details');
        const mark = current.row.querySelector('[data-state]');
        const { state, label, time } = event.detail.machineStatus;
        mark.dataset.state = state;
        mark.querySelector('[data-machine-status]').textContent = label;
        mark.querySelector('[data-machine-time]').textContent = time;
        const progress = task.querySelector('[data-week-progress]');
        if (progress) {
            const machines = new Set();
            const pending = new Set();
            for (const row of task.querySelectorAll('[data-machine]')) {
                machines.add(row.dataset.id);
                if (row.querySelector('[data-state]').dataset.state !== 'completed')
                    pending.add(row.dataset.id);
            }
            progress.textContent = machines.size - pending.size + '/' + machines.size;
            const filter = task.querySelector('[data-week-filter]');
            if (filter) {
                filter.querySelector('[value=pending]').textContent =
                    'Chưa xong (' + pending.size + ')';
                filter.querySelector('[value=done]').textContent =
                    'Đã làm (' + (machines.size - pending.size) + ')';
            }
        }
    });
    back.addEventListener('click', () => {
        if (!current) return;
        const { row, button, items, template, scroll, title } = current;
        template.content.append(content.querySelector('.pm-week-detail'));
        items.hidden = false;
        heading.textContent = title;
        back.hidden = true;
        const task = row.closest('details');
        filterRows(task);
        (row.hidden ? task.querySelector('summary') : button).focus({ preventScroll: true });
        menu.scrollTop = scroll;
        current = null;
        positionMenu();
    });
    new ResizeObserver(positionMenu).observe(menu);
    let anchor;
    let request;
    function positionMenu() {
        if (!menu.open || !anchor) return;
        const rect = anchor.getBoundingClientRect();
        const left = Math.min(rect.left, innerWidth - menu.offsetWidth - 8);
        const below = rect.bottom + 4;
        const top =
            below + menu.offsetHeight < innerHeight - 8 ? below : rect.top - menu.offsetHeight - 4;
        menu.style.left = Math.max(8, left) + 'px';
        menu.style.top = Math.max(8, top) + 'px';
    }
    function openSingleVisit(cell) {
        if (!new URL(cell.href).searchParams.has('cellMachineId')) return;
        const visits = content.querySelectorAll('[data-week-machine]');
        if (visits.length === 1) visits[0].click();
    }
    async function openWeek(cell, template) {
        request?.abort();
        let items = template?.content.cloneNode(true);
        if (!items) {
            const controller = new AbortController();
            request = controller;
            cell.setAttribute('aria-busy', 'true');
            controller.signal.addEventListener('abort', () => cell.removeAttribute('aria-busy'));
            try {
                const url = new URL(cell.href);
                url.searchParams.set('quick', '1');
                const response = await fetch(url, { signal: controller.signal });
                if (!response.ok) throw new Error();
                const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
                items = doc.querySelector('[data-week-items]');
                if (!items) throw new Error();
            } catch {
                items = 'Không tải được checklist. Vui lòng thử lại.';
            } finally {
                if (request === controller) {
                    request = null;
                    cell.removeAttribute('aria-busy');
                }
            }
            if (controller.signal.aborted || !cell.isConnected || menu.open) return;
        }
        current = null;
        back.hidden = true;
        anchor = cell;
        menu.querySelector('h2').textContent =
            `${cell.dataset.group || 'PM'} · ${cell.dataset.week}`;
        content.replaceChildren(items);
        openSingleVisit(cell);
        menu.scrollTop = 0;
        menu.showModal();
        positionMenu();
    }
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') request?.abort();
    });
    window.addEventListener('resize', positionMenu);
    table.addEventListener('click', (event) => {
        const cell = event.target.closest('.pm-annual-cell');
        if (!cell || event.ctrlKey || event.metaKey || event.shiftKey) return;
        event.preventDefault();
        openWeek(cell);
    });
    const initial = document.querySelector('[data-week-checklist]');
    const selected = table.querySelector('.is-selected .pm-annual-cell');
    if (initial && selected) {
        selected.scrollIntoView({ block: 'center', inline: 'center' });
        openWeek(selected, initial);
    }

    const taskDialog = document.querySelector('[data-annual-task-dialog]');
    if (taskDialog) {
        const taskTitle = taskDialog.querySelector('[data-annual-task-title]');
        const taskFrequency = taskDialog.querySelector('[data-annual-task-frequency]');
        const taskMachines = taskDialog.querySelector('[data-annual-task-machines]');
        const devices = taskDialog.querySelector('.pm-task-devices');
        const deviceList = devices.querySelector('ul');
        const taskPartRow = taskDialog.querySelector('[data-annual-task-part-row]');
        const taskPart = taskDialog.querySelector('[data-annual-task-part]');
        const taskChecklist = taskDialog.querySelector('[data-annual-task-checklist]');

        table.addEventListener('click', (event) => {
            const button = event.target.closest('[data-open-annual-task-details]');
            if (!button) return;

            taskTitle.textContent = button.dataset.planTitle || '';
            taskFrequency.textContent = button.dataset.planFrequency || '';
            const codes = (button.dataset.planMachines || '').split(', ').filter(Boolean);
            taskMachines.closest('[data-annual-single-device]').hidden = codes.length > 1;
            taskMachines.textContent = codes[0] || 'Chưa gán thiết bị';
            devices.hidden = codes.length <= 1;
            devices.open = false;
            devices.querySelector('[data-device-count]').textContent = codes.length;
            deviceList.replaceChildren();
            if (!devices.hidden) {
                for (const code of codes) {
                    const item = document.createElement('li');
                    item.textContent = code;
                    deviceList.append(item);
                }
                deviceList.scrollTop = 0;
            }
            taskPart.textContent = button.dataset.planPart || '';
            taskPartRow.hidden = !button.dataset.planPart;
            taskChecklist.replaceChildren();

            const checklist = (button.dataset.planChecklist || '')
                .split(/\r?\n/)
                .map((step) => step.trim())
                .filter(Boolean);
            if (checklist.length) {
                for (const step of checklist) {
                    const item = document.createElement('li');
                    item.textContent = step;
                    taskChecklist.append(item);
                }
            } else {
                const empty = document.createElement('li');
                empty.textContent = 'Chưa có checklist mẫu.';
                taskChecklist.append(empty);
            }

            taskDialog.showModal();
        });
    }

    const toggles = [...table.querySelectorAll('[data-annual-group-toggle]')];
    const taskRows = [...table.querySelectorAll('[data-annual-task-row]')];
    const summaryRows = [...table.querySelectorAll('[data-annual-group-summary]')];
    function setGroupExpanded(groupKey, expanded) {
        const groupToggles = toggles.filter(
            (button) => button.dataset.annualGroupToggle === groupKey
        );
        if (!groupToggles.length) return;
        for (const toggle of groupToggles) {
            toggle.setAttribute('aria-expanded', String(expanded));
            const icon = toggle.querySelector('.pm-annual-group-toggle-icon');
            if (icon) icon.textContent = expanded ? '−' : '+';
        }
        for (const row of summaryRows) {
            if (row.dataset.annualGroupSummary === groupKey) row.hidden = expanded;
        }
        for (const row of taskRows) {
            if (row.dataset.annualTaskRow === groupKey) row.hidden = !expanded;
        }
    }

    for (const toggle of toggles) {
        toggle.addEventListener('click', () => {
            setGroupExpanded(
                toggle.dataset.annualGroupToggle,
                toggle.getAttribute('aria-expanded') !== 'true'
            );
        });
    }
    document.querySelector('[data-annual-expand-all]')?.addEventListener('click', () => {
        for (const groupKey of new Set(toggles.map((toggle) => toggle.dataset.annualGroupToggle)))
            setGroupExpanded(groupKey, true);
    });
    document.querySelector('[data-annual-collapse-all]')?.addEventListener('click', () => {
        for (const groupKey of new Set(toggles.map((toggle) => toggle.dataset.annualGroupToggle)))
            setGroupExpanded(groupKey, false);
    });
})();

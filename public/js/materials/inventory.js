document.addEventListener('DOMContentLoaded', () => {
    const searchInput = document.getElementById('inventory-search');
    const statusFilter = document.getElementById('inventory-status-filter');
    const drawer = document.getElementById('inventory-drawer');
    const itemModal = document.getElementById('inventory-item-modal');
    const itemForm = document.getElementById('inventory-item-form');
    const movementModal = document.getElementById('inventory-movement-modal');
    const movementForm = document.getElementById('inventory-movement-form');

    const requestJson = async (url, options) => {
        const response = await fetch(url, options);
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || 'Request failed');
        return body;
    };

    const setupInventoryItemAutocomplete = () => {
        if (!itemForm) return;
        const nameInput = itemForm.querySelector('.inventory-material-search-input');
        if (!nameInput) return;

        const searchUrl = itemForm.dataset.materialSearchUrl || '/materials/api/materials/suggestions';
        const row = nameInput.closest('.materials-sheet-row') || nameInput.parentElement;
        if (!row) return;

        let debounceTimer = null;
        let requestSequence = 0;

        const menu = document.createElement('div');
        menu.className = 'materials-autocomplete-menu';
        menu.hidden = true;
        row.appendChild(menu);

        const closeMenu = () => {
            menu.hidden = true;
            menu.innerHTML = '';
        };

        const setEditModeFromSuggestion = (item) => {
            itemForm.elements.materialId.value = String(item.id || '');
            itemForm.elements.name.value = item.name || '';
            itemForm.elements.model.value = item.model || '';
            itemForm.elements.supplier.value = item.supplier || '';
            itemForm.elements.minimumStock.value = String(item.minimumStock ?? 2);
            itemForm.elements.remark.value = item.remark || '';
            document.getElementById('inventory-item-form-title').textContent = 'Edit material';
            document.getElementById('inventory-initial-stock-row').hidden = true;
        };

        const searchSuggestions = async (keyword) => {
            const params = new URLSearchParams({
                q: keyword,
                limit: '12'
            });
            const response = await fetch(`${searchUrl}?${params.toString()}`);
            if (!response.ok) {
                const body = await response.json().catch(() => ({}));
                throw new Error(body.error || 'Failed to load suggestions.');
            }
            const data = await response.json().catch(() => []);
            return Array.isArray(data) ? data : [];
        };

        const openMenu = (items) => {
            if (!items.length) {
                closeMenu();
                return;
            }

            menu.innerHTML = '';
            items.forEach((item) => {
                const optionButton = document.createElement('button');
                optionButton.type = 'button';
                optionButton.className = 'materials-autocomplete-item';

                const primary = document.createElement('span');
                primary.className = 'materials-autocomplete-primary';
                primary.textContent = item.name || '-';

                const details = [item.model, item.supplier].filter(Boolean).join(' • ');
                const secondary = document.createElement('span');
                secondary.className = 'materials-autocomplete-secondary';
                secondary.textContent = details || 'No model/supplier';

                optionButton.append(primary, secondary);
                optionButton.addEventListener('mousedown', (event) => {
                    event.preventDefault();
                    setEditModeFromSuggestion(item);
                    closeMenu();
                });
                menu.appendChild(optionButton);
            });

            menu.hidden = false;
        };

        const requestAndRender = (keyword) => {
            if (debounceTimer) clearTimeout(debounceTimer);
            debounceTimer = setTimeout(async () => {
                const currentRequest = ++requestSequence;
                try {
                    const items = await searchSuggestions(keyword);
                    if (currentRequest !== requestSequence) return;
                    openMenu(items);
                } catch (_error) {
                    closeMenu();
                }
            }, 220);
        };

        nameInput.addEventListener('focus', () => requestAndRender(nameInput.value.trim()));
        nameInput.addEventListener('input', () => {
            itemForm.elements.materialId.value = '';
            requestAndRender(nameInput.value.trim());
        });
        nameInput.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') closeMenu();
        });

        document.addEventListener('click', (event) => {
            if (event.target === nameInput || menu.contains(event.target)) return;
            closeMenu();
        });
    };

    setupInventoryItemAutocomplete();

    const setModalState = (modal, isOpen) => {
        modal?.setAttribute('aria-hidden', String(!isOpen));
    };

    const filterRows = () => {
        const term = searchInput?.value.trim().toLowerCase() || '';
        const status = statusFilter?.value || 'all';
        document.querySelectorAll('.inventory-table tbody tr[data-material-id]').forEach((row) => {
            const matchesSearch = row.textContent.toLowerCase().includes(term);
            const isLowStock = Boolean(row.querySelector('.inventory-status.low'));
            const matchesStatus =
                status === 'all' ||
                (status === 'low' && isLowStock) ||
                (status === 'healthy' && !isLowStock);
            row.hidden = !matchesSearch || !matchesStatus;
        });
    };

    const addCell = (row, value) => {
        const cell = document.createElement('td');
        cell.textContent = value || '-';
        row.append(cell);
    };

    const renderHistory = (elementId, rows, fields, emptyColumnCount, emptyMessage) => {
        const body = document.getElementById(elementId);
        if (!body) return;
        body.replaceChildren();
        if (!rows.length) {
            const row = document.createElement('tr');
            const cell = document.createElement('td');
            cell.colSpan = emptyColumnCount;
            cell.textContent = emptyMessage;
            row.append(cell);
            body.append(row);
            return;
        }
        rows.forEach((entry) => {
            const row = document.createElement('tr');
            fields.forEach((field) => addCell(row, entry[field]));
            body.append(row);
        });
    };

    const openHistory = async (button) => {
        const materialId = button.dataset.materialId;
        const materialName = button.closest('tr')?.dataset.materialName || 'Material';
        document.getElementById('inventory-drawer-title').textContent = materialName;
        drawer?.classList.add('open');
        drawer?.setAttribute('aria-hidden', 'false');

        try {
            const history = await requestJson(`/materials/api/inventory/${materialId}/history`);
            document.getElementById('drawer-stock').textContent = history.stock ?? '0';
            document.getElementById('drawer-min-stock').textContent = history.minimumStock ?? '0';
            renderHistory(
                'inventory-import-body',
                history.imports || [],
                ['date', 'quantity', 'source', 'createdBy'],
                4,
                'No import logs'
            );
            renderHistory(
                'inventory-usage-body',
                history.usages || [],
                ['date', 'quantity', 'machine', 'reason', 'createdBy'],
                5,
                'No usage logs'
            );
        } catch (error) {
            renderHistory('inventory-import-body', [], [], 4, error.message);
            renderHistory('inventory-usage-body', [], [], 5, error.message);
        }
    };

    searchInput?.addEventListener('input', filterRows);
    statusFilter?.addEventListener('change', filterRows);

    const filterDropdown = document.getElementById('inventory-filter-dropdown');
    const filterTrigger = document.getElementById('inventory-filter-trigger');
    const filterLabel = document.getElementById('inventory-filter-label');
    const filterOptions = document.querySelectorAll('.inventory-filter-option');

    filterTrigger?.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = filterDropdown?.classList.toggle('open');
        filterTrigger.setAttribute('aria-expanded', String(isOpen));
    });

    filterOptions.forEach((option) => {
        option.addEventListener('click', (e) => {
            e.stopPropagation();
            const val = option.dataset.value;
            if (statusFilter) {
                statusFilter.value = val;
            }
            if (filterLabel) {
                filterLabel.textContent = option.textContent.trim();
            }
            filterOptions.forEach((opt) => opt.classList.remove('active'));
            option.classList.add('active');
            filterDropdown?.classList.remove('open');
            filterTrigger?.setAttribute('aria-expanded', 'false');
            filterRows();
        });
    });

    document.addEventListener('click', (e) => {
        if (!filterDropdown?.contains(e.target)) {
            filterDropdown?.classList.remove('open');
            filterTrigger?.setAttribute('aria-expanded', 'false');
        }
    });

    document.querySelectorAll('.inventory-detail-btn').forEach((button) => {
        button.addEventListener('click', () => openHistory(button));
    });

    document.querySelector('[data-close-drawer]')?.addEventListener('click', () => {
        drawer?.classList.remove('open');
        drawer?.setAttribute('aria-hidden', 'true');
    });

    document.querySelector('[data-inventory-create]')?.addEventListener('click', () => {
        itemForm?.reset();
        itemForm.elements.materialId.value = '';
        itemForm.elements.minimumStock.value = '2';
        itemForm.elements.initialStock.value = '0';
        document.getElementById('inventory-item-form-title').textContent = 'Add material';
        document.getElementById('inventory-initial-stock-row').hidden = false;
        setModalState(itemModal, true);
    });

    document.querySelectorAll('.inventory-edit-btn').forEach((button) => {
        button.addEventListener('click', () => {
            const row = button.closest('tr');
            itemForm.elements.materialId.value = row.dataset.materialId;
            itemForm.elements.name.value = row.dataset.materialName || '';
            itemForm.elements.model.value = row.dataset.materialModel || '';
            itemForm.elements.supplier.value = row.dataset.materialSupplier || '';
            itemForm.elements.minimumStock.value = row.dataset.materialMinimumStock || '2';
            itemForm.elements.remark.value = row.dataset.materialRemark || '';
            document.getElementById('inventory-item-form-title').textContent = 'Edit material';
            document.getElementById('inventory-initial-stock-row').hidden = true;
            setModalState(itemModal, true);
        });
    });

    itemForm?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const materialId = itemForm.elements.materialId.value;
        const data = Object.fromEntries(new FormData(itemForm));
        try {
            await requestJson(
                materialId
                    ? `/materials/api/inventory/items/${materialId}`
                    : '/materials/api/inventory/items',
                {
                    method: materialId ? 'PUT' : 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(data)
                }
            );
            window.location.reload();
        } catch (error) {
            window.alert(error.message);
        }
    });

    document.querySelectorAll('.inventory-movement-btn').forEach((button) => {
        button.addEventListener('click', () => {
            const row = button.closest('tr');
            movementForm?.reset();
            movementForm.elements.materialId.value = row.dataset.materialId;
            movementForm.elements.transactionType.value = 'IMPORT';
            movementForm.elements.quantity.value = '1';
            movementForm.elements.source.value = 'Manual inventory adjustment';
            movementForm.elements.reason.value = '';
            document.getElementById('inventory-movement-title').textContent =
                `Adjust stock: ${row.dataset.materialName}`;
            setModalState(movementModal, true);
        });
    });

    movementForm?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const data = Object.fromEntries(new FormData(movementForm));
        try {
            await requestJson(`/materials/api/inventory/items/${data.materialId}/movements`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data)
            });
            window.location.reload();
        } catch (error) {
            window.alert(error.message);
        }
    });

    document.querySelectorAll('.inventory-delete-btn').forEach((button) => {
        button.addEventListener('click', async () => {
            const row = button.closest('tr');
            if (!window.confirm(`Archive material "${row.dataset.materialName}"?`)) return;
            try {
                await requestJson(`/materials/api/inventory/items/${row.dataset.materialId}`, {
                    method: 'DELETE'
                });
                window.location.reload();
            } catch (error) {
                window.alert(error.message);
            }
        });
    });

    document.querySelectorAll('[data-inventory-modal-close]').forEach((button) => {
        button.addEventListener('click', () =>
            setModalState(button.closest('.materials-modal'), false)
        );
    });

    document
        .querySelectorAll('#inventory-item-modal, #inventory-movement-modal')
        .forEach((modal) => {
            modal.addEventListener('click', (event) => {
                if (event.target === modal) setModalState(modal, false);
            });
        });
});

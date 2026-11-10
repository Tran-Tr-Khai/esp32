document.addEventListener('DOMContentLoaded', () => {
    const t = (value) => window.AppI18n?.t?.(value) || value;
    const searchInput = document.getElementById('inventory-search');
    const statusFilter = document.getElementById('inventory-status-filter');
    const drawer = document.getElementById('inventory-drawer');
    const itemModal = document.getElementById('inventory-item-modal');
    const itemForm = document.getElementById('inventory-item-form');
    const movementModal = document.getElementById('inventory-movement-modal');
    const movementForm = document.getElementById('inventory-movement-form');
    const machineListModal = document.getElementById('inventory-machine-list-modal');
    const machineList = document.getElementById('inventory-machine-list');
    const imageModal = document.getElementById('inventory-image-modal');
    const imagePreview = document.getElementById('inventory-image-preview');
    const recordCount = document.getElementById('inventory-record-count');
    const previousPageButton = document.getElementById('inventory-page-previous');
    const nextPageButton = document.getElementById('inventory-page-next');
    const itemSubmitLabel = document.getElementById('inventory-item-submit-label');
    const materialImageInput = document.getElementById('inventory-material-image');
    const materialImagePreview = document.getElementById('inventory-material-image-preview');
    const materialImageDropZone = document.querySelector('.inventory-image-upload');
    const pageSize = 50;
    let currentPage = 1;

    const requestJson = async (url, options) => {
        const response = await fetch(url, options);
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || t('Request failed'));
        if (body.imageWarning) window.alert(body.imageWarning);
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
            itemForm.elements.code.value = item.code || '';
            itemForm.elements.name.value = item.name || '';
            nameInput.value = item.name || '';
            itemForm.elements.model.value = item.model || '';
            itemForm.elements.supplier.value = item.supplier || '';
            itemForm.elements.expiryDate.value = item.expiry_date || '';
            itemForm.elements.operatingLifeMonths.value = item.operating_life_months ?? '';
            itemForm.elements.minimumStock.value = String(item.minimumStock ?? 2);
            itemForm.elements.remark.value = item.remark || '';
            document.getElementById('inventory-item-form-title').textContent = t('Edit material');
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
                throw new Error(body.error || t('Failed to load suggestions.'));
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
            secondary.textContent = details || t('No model/supplier');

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

        nameInput.addEventListener('focus', () => {
            nameInput.removeAttribute('readonly');
            requestAndRender(nameInput.value.trim());
        });
        nameInput.addEventListener('input', () => {
            itemForm.elements.materialId.value = '';
            itemForm.elements.name.value = nameInput.value;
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

    const setItemFormMode = (isEdit) => {
        if (!itemForm) return;
        itemForm.dataset.mode = isEdit ? 'edit' : 'add';
        document.getElementById('inventory-item-form-title').textContent = isEdit
            ? t('Edit material')
            : t('Add material');
        if (itemSubmitLabel) itemSubmitLabel.textContent = isEdit ? t('Save changes') : t('Add material');
        document.getElementById('inventory-initial-stock-row').hidden = isEdit;
    };

    const showMaterialImagePreview = (source = '') => {
        if (!materialImagePreview) return;
        materialImagePreview.hidden = !source;
        if (source) materialImagePreview.src = source;
        else materialImagePreview.removeAttribute('src');
        materialImageDropZone?.classList.toggle('has-preview', Boolean(source));
    };

    const previewSelectedMaterialImage = () => {
        const file = materialImageInput?.files?.[0];
        if (!file) return showMaterialImagePreview();
        showMaterialImagePreview(URL.createObjectURL(file));
    };

    materialImageInput?.addEventListener('change', previewSelectedMaterialImage);
    materialImageDropZone?.addEventListener('dragover', (event) => {
        event.preventDefault();
        materialImageDropZone.classList.add('is-dragging');
    });
    materialImageDropZone?.addEventListener('dragleave', () => {
        materialImageDropZone.classList.remove('is-dragging');
    });
    materialImageDropZone?.addEventListener('drop', (event) => {
        event.preventDefault();
        materialImageDropZone.classList.remove('is-dragging');
        const file = event.dataTransfer?.files?.[0];
        if (!file || !file.type.startsWith('image/') || !materialImageInput) return;
        const transfer = new DataTransfer();
        transfer.items.add(file);
        materialImageInput.files = transfer.files;
        previewSelectedMaterialImage();
    });

    const supplierNames = new Map();
    document.querySelectorAll('.inventory-table tbody tr[data-material-supplier]').forEach((row) => {
        const supplier = row.dataset.materialSupplier?.trim();
        if (supplier && !supplierNames.has(supplier.toLocaleLowerCase())) {
            supplierNames.set(supplier.toLocaleLowerCase(), supplier);
        }
    });
    const suppliers = Array.from(supplierNames.values()).sort((a, b) => a.localeCompare(b));
    const supplierInput = itemForm?.querySelector('.inventory-supplier-search-input');
    const supplierValue = itemForm?.elements?.supplier;
    const supplierField = supplierInput?.closest('.materials-sheet-row');
    const supplierMenu = document.createElement('div');
    supplierMenu.className = 'materials-autocomplete-menu';
    supplierMenu.hidden = true;
    supplierField?.append(supplierMenu);

    const closeSupplierMenu = () => {
        supplierMenu.hidden = true;
        supplierMenu.replaceChildren();
    };
    const renderSupplierMenu = () => {
        const keyword = supplierInput.value.trim().toLocaleLowerCase();
        const matches = suppliers.filter((supplier) => supplier.toLocaleLowerCase().includes(keyword)).slice(0, 10);
        supplierMenu.replaceChildren();
        matches.forEach((supplier) => {
            const option = document.createElement('button');
            option.type = 'button';
            option.className = 'materials-autocomplete-item';
            option.textContent = supplier;
            option.addEventListener('mousedown', (event) => {
                event.preventDefault();
                supplierInput.value = supplier;
                if (supplierValue) supplierValue.value = supplier;
                closeSupplierMenu();
            });
            supplierMenu.append(option);
        });
        supplierMenu.hidden = matches.length === 0;
    };
    supplierInput?.addEventListener('focus', () => {
        supplierInput.removeAttribute('readonly');
        renderSupplierMenu();
    });
    supplierInput?.addEventListener('input', renderSupplierMenu);
    document.addEventListener('click', (event) => {
        if (!supplierField?.contains(event.target)) closeSupplierMenu();
    });

    supplierInput?.addEventListener('input', () => {
        if (supplierValue) supplierValue.value = supplierInput.value;
    });

    document
        .querySelectorAll('#inventory-search, .inventory-material-search-input, .inventory-supplier-search-input')
        .forEach((input) => input.setAttribute('autocomplete', 'off'));

    const filterRows = () => {
        const term = searchInput?.value.trim().toLowerCase() || '';
        const status = statusFilter?.value || 'all';
        const rows = Array.from(
            document.querySelectorAll('.inventory-table tbody tr[data-material-id]')
        );
        rows.forEach((row) => {
            const matchesSearch = row.textContent.toLowerCase().includes(term);
            const isLowStock = Boolean(row.querySelector('.inventory-status.low'));
            const matchesStatus =
                status === 'all' ||
                (status === 'low' && isLowStock) ||
                (status === 'healthy' && !isLowStock);
            row.dataset.inventoryMatchesFilter = String(matchesSearch && matchesStatus);
        });
        currentPage = 1;
        renderPagination(rows);
    };

    const renderPagination = (allRows = Array.from(document.querySelectorAll('.inventory-table tbody tr[data-material-id]'))) => {
        const matchingRows = allRows.filter((row) => row.dataset.inventoryMatchesFilter !== 'false');
        const total = matchingRows.length;
        const pageCount = Math.max(1, Math.ceil(total / pageSize));
        currentPage = Math.min(currentPage, pageCount);
        const firstIndex = (currentPage - 1) * pageSize;
        const lastIndex = Math.min(firstIndex + pageSize, total);

        allRows.forEach((row) => {
            const rowIndex = matchingRows.indexOf(row);
            row.hidden = rowIndex < firstIndex || rowIndex >= lastIndex;
        });

        if (recordCount) {
            recordCount.textContent = total ? `${firstIndex + 1}\u2013${lastIndex} of ${total.toLocaleString()}` : '0 of 0';
        }
        if (previousPageButton) previousPageButton.disabled = currentPage === 1;
        if (nextPageButton) nextPageButton.disabled = currentPage === pageCount;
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
                t('No import logs')
            );
            renderHistory(
                'inventory-usage-body',
                history.usages || [],
                ['date', 'quantity', 'machine', 'reason', 'createdBy'],
                5,
                t('No usage logs')
            );
        } catch (error) {
            renderHistory('inventory-import-body', [], [], 4, error.message);
            renderHistory('inventory-usage-body', [], [], 5, error.message);
        }
    };

    searchInput?.addEventListener('input', filterRows);
    statusFilter?.addEventListener('change', filterRows);
    previousPageButton?.addEventListener('click', () => {
        if (currentPage <= 1) return;
        currentPage -= 1;
        renderPagination();
    });
    nextPageButton?.addEventListener('click', () => {
        const matchingRows = document.querySelectorAll(
            '.inventory-table tbody tr[data-material-id][data-inventory-matches-filter="true"]'
        );
        if (currentPage >= Math.ceil(matchingRows.length / pageSize)) return;
        currentPage += 1;
        renderPagination();
    });
    filterRows();
    const initialSearch = new URLSearchParams(window.location.search).get('search');
    if (initialSearch && searchInput) {
        searchInput.value = initialSearch;
        filterRows();
    }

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

    const openMachineList = (button) => {
        let machines = [];
        try {
            machines = JSON.parse(button.dataset.machineList || '[]');
        } catch (_error) {
            machines = [];
        }
        const materialName = button.closest('tr')?.dataset.materialName || 'Material';
        document.getElementById('inventory-machine-list-title').textContent =
            `${t('Machine list')}: ${materialName}`;
        machineList?.replaceChildren();
        if (!machines.length) {
            const row = document.createElement('tr');
            const cell = document.createElement('td');
            cell.colSpan = 2;
            cell.textContent = t('No machines are using this material.');
            row.append(cell);
            machineList?.append(row);
        }
        machines.forEach((machine) => {
            const row = document.createElement('tr');
            const nameCell = document.createElement('td');
            nameCell.textContent = machine.name || '-';
            const linkCell = document.createElement('td');
            const link = document.createElement('a');
            link.href = `/materials/machine/${machine.id}`;
            link.textContent = t('Open');
            link.setAttribute('aria-label', `${t('Open')} ${machine.name || t('Machine')}`);
            linkCell.append(link);
            row.append(nameCell, linkCell);
            machineList?.append(row);
        });
        setModalState(machineListModal, true);
    };

    document.querySelectorAll('.inventory-machine-list-btn').forEach((button) => {
        button.addEventListener('click', () => openMachineList(button));
    });

    document.querySelector('[data-machine-list-modal-close]')?.addEventListener('click', () => {
        setModalState(machineListModal, false);
    });

    document.querySelectorAll('[data-inventory-image]').forEach((button) => {
        button.addEventListener('click', () => {
            imagePreview.src = button.dataset.inventoryImage;
            imagePreview.alt = button.dataset.inventoryImageAlt || 'Material image';
            setModalState(imageModal, true);
        });
    });
    document.querySelector('[data-inventory-image-close]')?.addEventListener('click', () => {
        setModalState(imageModal, false);
        imagePreview.removeAttribute('src');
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
        itemForm.elements.unitPrice.value = '';
        setItemFormMode(false);
        showMaterialImagePreview();
        setModalState(itemModal, true);
    });

    document.querySelectorAll('.inventory-edit-btn').forEach((button) => {
        button.addEventListener('click', () => {
            const row = button.closest('tr');
            itemForm.elements.materialId.value = row.dataset.materialId;
            itemForm.elements.code.value = row.dataset.materialCode || '';
            itemForm.elements.name.value = row.dataset.materialName || '';
            itemForm.querySelector('.inventory-material-search-input').value = row.dataset.materialName || '';
            itemForm.elements.model.value = row.dataset.materialModel || '';
            itemForm.elements.supplier.value = row.dataset.materialSupplier || '';
            itemForm.querySelector('.inventory-supplier-search-input').value = row.dataset.materialSupplier || '';
            itemForm.elements.expiryDate.value = row.dataset.materialExpiryDate || '';
            itemForm.elements.operatingLifeMonths.value = row.dataset.materialOperatingLifeMonths || '';
            itemForm.elements.minimumStock.value = row.dataset.materialMinimumStock || '2';
            itemForm.elements.remark.value = row.dataset.materialRemark || '';
            itemForm.elements.unitPrice.value = row.dataset.materialUnitPrice || '';
            itemForm.elements.image.value = '';
            setItemFormMode(true);
            showMaterialImagePreview(
                row.querySelector('[data-inventory-image]')?.dataset.inventoryImage || ''
            );
            setModalState(itemModal, true);
        });
    });

    itemForm?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const materialId = itemForm.elements.materialId.value;
        const data = new FormData(itemForm);
        try {
            await requestJson(
                materialId
                    ? `/materials/api/inventory/items/${materialId}`
                    : '/materials/api/inventory/items',
                {
                    method: materialId ? 'PUT' : 'POST',
                    body: data
                }
            );
            window.location.reload();
        } catch (error) {
            window.alert(error.message);
        }
    });

    const syncMovementReasons = () => {
        if (!movementForm) return;
        const allowedReasons =
            movementForm.elements.transactionType.value === 'IN'
                ? new Set(['RECEIVED'])
                : new Set(['DAMAGED', 'EXPIRED']);
        Array.from(movementForm.elements.reason.options).forEach((option) => {
            if (!option.value) return;
            const isAllowed = allowedReasons.has(option.value);
            option.disabled = !isAllowed;
            option.hidden = !isAllowed;
        });
        if (!allowedReasons.has(movementForm.elements.reason.value)) {
            movementForm.elements.reason.value = '';
        }
    };

    movementForm?.elements.transactionType.addEventListener('change', syncMovementReasons);

    document.querySelectorAll('.inventory-movement-btn').forEach((button) => {
        button.addEventListener('click', () => {
            const row = button.closest('tr');
            movementForm?.reset();
            movementForm.elements.materialId.value = row.dataset.materialId;
            movementForm.elements.transactionType.value = 'IN';
            movementForm.elements.quantity.value = '1';
            movementForm.elements.source.value = 'Manual inventory adjustment';
            movementForm.elements.reason.value = '';
            syncMovementReasons();
            document.getElementById('inventory-movement-title').textContent =
                `${t('Adjust stock')}: ${row.dataset.materialName}`;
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
            if (!window.confirm(`${t('Archive material')} "${row.dataset.materialName}"?`)) return;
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

});

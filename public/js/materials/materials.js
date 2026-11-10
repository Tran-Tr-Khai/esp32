document.addEventListener('DOMContentLoaded', () => {
    const t = (value) => window.AppI18n?.t?.(value) || value;
    const setupMaterialAutocomplete = () => {
        const form = document.querySelector('.materials-create-material-form');
        if (!form) return;

        const nameInput = form.querySelector('.materials-material-search-input');
        if (!nameInput) return;

        const searchUrl = form.dataset.materialSearchUrl || '/materials/api/materials/suggestions';
        const modelInput = form.elements.model;
        const supplierInput = form.elements.supplier;
        const materialIdInput = form.elements.materialId;
        const materialNameValue = form.elements.name;

        let debounceTimer = null;
        let requestSequence = 0;

        const row = nameInput.closest('.materials-sheet-row') || nameInput.parentElement;
        if (!row) return;

        const menu = document.createElement('div');
        menu.className = 'materials-autocomplete-menu';
        menu.hidden = true;
        row.appendChild(menu);

        const closeMenu = () => {
            menu.hidden = true;
            menu.innerHTML = '';
        };

        const searchSuggestions = async (keyword) => {
            const params = new URLSearchParams({
                q: keyword,
                limit: '12'
            });
            const response = await fetch(`${searchUrl}?${params.toString()}`);
            if (!response.ok) {
                const body = await response.json().catch(() => ({}));
                throw new Error(body.error || t('Failed to load material suggestions.'));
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

                optionButton.appendChild(primary);
                optionButton.appendChild(secondary);

                optionButton.addEventListener('mousedown', (event) => {
                    event.preventDefault();
                    nameInput.value = item.name || '';
                    if (materialNameValue) materialNameValue.value = nameInput.value;
                    if (materialIdInput) materialIdInput.value = item.id || '';
                    if (modelInput) modelInput.value = item.model || '';
                    if (supplierInput) supplierInput.value = item.supplier || '';
                    if (form.elements.expiryDate) form.elements.expiryDate.value = item.expiry_date || '';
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
            if (materialIdInput) materialIdInput.value = '';
            if (materialNameValue) materialNameValue.value = nameInput.value;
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

    setupMaterialAutocomplete();

    const setupMachineAutocomplete = () => {
        const form = document.querySelector('.materials-create-machine-form');
        if (!form) return;

        const nameInput = form.querySelector('.materials-machine-search-input');
        if (!nameInput) return;

        const searchUrl = form.dataset.machineSearchUrl || '/materials/api/machines/suggestions';
        const workshopId = form.dataset.workshopId;
        const modelInput = form.elements.model;
        const manufacturerInput = form.elements.manufacturer;
        const statusInput = form.elements.status;
        const storageLocationInput = form.elements.storageLocation;
        const machineNameValue = form.elements.name;

        let debounceTimer = null;
        let requestSequence = 0;

        const row = nameInput.closest('.materials-sheet-row') || nameInput.parentElement;
        if (!row) return;

        const menu = document.createElement('div');
        menu.className = 'materials-autocomplete-menu';
        menu.hidden = true;
        row.appendChild(menu);

        const closeMenu = () => {
            menu.hidden = true;
            menu.innerHTML = '';
        };

        const searchSuggestions = async (keyword) => {
            const params = new URLSearchParams({
                q: keyword,
                limit: '12'
            });
            if (workshopId) params.set('workshopId', workshopId);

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

                const details = [item.model, item.manufacturer].filter(Boolean).join(' • ');
                const secondary = document.createElement('span');
                secondary.className = 'materials-autocomplete-secondary';
                secondary.textContent = details || t('No model/manufacturer');

                optionButton.appendChild(primary);
                optionButton.appendChild(secondary);

                optionButton.addEventListener('mousedown', (event) => {
                    event.preventDefault();
                    nameInput.value = item.name || '';
                    if (machineNameValue) machineNameValue.value = nameInput.value;
                    if (modelInput) modelInput.value = item.model || '';
                    if (manufacturerInput) manufacturerInput.value = item.manufacturer || '';
                    if (statusInput && item.status) statusInput.value = item.status;
                    if (storageLocationInput && item.storageLocation) {
                        storageLocationInput.value = item.storageLocation;
                    }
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
            if (machineNameValue) machineNameValue.value = nameInput.value;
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

    setupMachineAutocomplete();

    const workshopChartCanvas = document.getElementById('materials-workshop-machine-chart');
    const workshopChartData = window.materialsWorkshopMachineChart;
    if (workshopChartCanvas && workshopChartData && window.Chart) {
        new Chart(workshopChartCanvas, {
            type: 'bar',
            data: {
                labels: workshopChartData.labels,
                datasets: [{
                    data: workshopChartData.data,
                    backgroundColor: '#da700d',
                    borderRadius: 5,
                    borderSkipped: false,
                    maxBarThickness: 46
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false }, tooltip: { displayColors: false } },
                scales: {
                    x: { grid: { display: false }, ticks: { color: '#687771' } },
                    y: { beginAtZero: true, ticks: { precision: 0, color: '#687771' }, grid: { color: '#e8eeeb' } }
                }
            }
        });
    }

    const teamFilter = document.querySelector('[data-selected-team]');
    if (teamFilter?.dataset.selectedTeam) teamFilter.value = teamFilter.dataset.selectedTeam;

    const machineToolbar = document.querySelector('.materials-machine-toolbar');
    const machineSearch = machineToolbar?.querySelector('[name="q"]');
    const machineSearchField = machineSearch?.closest('.materials-toolbar-search-field');
    const workshopMachines = Array.isArray(window.materialsWorkshopMachineOptions)
        ? window.materialsWorkshopMachineOptions
        : [];
    const machineSearchMenu = document.createElement('div');
    machineSearchMenu.className = 'materials-autocomplete-menu materials-toolbar-search-menu';
    machineSearchMenu.hidden = true;
    machineSearchField?.append(machineSearchMenu);
    let machineFilterTimer;

    const closeMachineSearchMenu = () => {
        machineSearchMenu.hidden = true;
        machineSearchMenu.replaceChildren();
    };

    const renderMachineSearchMenu = () => {
        const keyword = machineSearch.value.trim().toLocaleLowerCase();
        const matches = workshopMachines
            .filter((machine) => [machine.name, machine.model, machine.manufacturer]
                .filter(Boolean)
                .some((value) => value.toLocaleLowerCase().includes(keyword)))
            .slice(0, 10);
        machineSearchMenu.replaceChildren();
        matches.forEach((machine) => {
            const option = document.createElement('button');
            option.type = 'button';
            option.className = 'materials-autocomplete-item';
            const primary = document.createElement('span');
            primary.className = 'materials-autocomplete-primary';
            primary.textContent = machine.name;
            const secondary = document.createElement('span');
            secondary.className = 'materials-autocomplete-secondary';
            secondary.textContent = [machine.model, machine.manufacturer].filter(Boolean).join(' • ') || t('No model/manufacturer');
            option.append(primary, secondary);
            option.addEventListener('mousedown', (event) => {
                event.preventDefault();
                clearTimeout(machineFilterTimer);
                machineSearch.value = machine.name;
                closeMachineSearchMenu();
                machineToolbar.requestSubmit();
            });
            machineSearchMenu.append(option);
        });
        machineSearchMenu.hidden = matches.length === 0;
    };

    machineSearch?.addEventListener('focus', renderMachineSearchMenu);
    machineSearch?.addEventListener('input', () => {
        renderMachineSearchMenu();
        clearTimeout(machineFilterTimer);
        machineFilterTimer = setTimeout(() => machineToolbar.requestSubmit(), 450);
    });
    teamFilter?.addEventListener('change', () => machineToolbar?.requestSubmit());
    document.addEventListener('click', (event) => {
        if (!machineSearchField?.contains(event.target)) closeMachineSearchMenu();
    });

        document
        .querySelectorAll('.materials-material-search-input, .materials-machine-search-input, .materials-workshop-search-input')
        .forEach((input) => input.setAttribute('autocomplete', 'off'));

    document.querySelectorAll('[data-select-all-teams]').forEach((toggle) => {
        const fieldset = toggle.closest('.materials-team-selector');
        const teamInputs = Array.from(fieldset.querySelectorAll('[name="responsibleTeamIds"]'));
        toggle.addEventListener('change', () => {
            teamInputs.forEach((input) => {
                input.checked = toggle.checked;
            });
        });
        teamInputs.forEach((input) => input.addEventListener('change', () => {
            toggle.checked = teamInputs.length > 0 && teamInputs.every((item) => item.checked);
        }));
    });

    const requestJson = async (url, options) => {
        const response = await fetch(url, options);
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || t('Request failed'));
        if (body.imageWarning) window.alert(body.imageWarning);
        return body;
    };

    document.querySelectorAll('.materials-open-modal').forEach((button) => {
        button.addEventListener('click', () => {
            const modal = document.getElementById(button.dataset.modal);
            if (modal) modal.setAttribute('aria-hidden', 'false');
        });
    });

    document.querySelectorAll('.materials-open-machine-edit').forEach((button) => {
        button.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            const form = document.querySelector('.materials-edit-machine-form');
            if (!form) return;
            form.elements.machineId.value = button.dataset.machineId;
            form.elements.code.value = button.dataset.machineCode || '';
            form.elements.name.value = button.dataset.machineName || '';
            form.elements.model.value = button.dataset.machineModel || '';
            form.elements.manufacturer.value = button.dataset.machineManufacturer || '';
            form.elements.status.value = button.dataset.machineStatus || 'Active';
            if (form.elements.storageLocation) {
                form.elements.storageLocation.value = button.dataset.machineLocation || '';
            }
            form.elements.description.value = button.dataset.machineDescription || '';
            form.elements.specifications.value = button.dataset.machineSpecifications || '';
            const selectedTeams = new Set((button.dataset.machineTeamIds || '').split(',').filter(Boolean));
            form.querySelectorAll('[name="responsibleTeamIds"]').forEach((input) => {
                input.checked = selectedTeams.has(input.value);
            });
            const modal = document.getElementById(button.dataset.modal);
            if (modal) modal.setAttribute('aria-hidden', 'false');
        });
    });

    document.querySelectorAll('.materials-image-trigger').forEach((button) => {
        button.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            const imageUrl = button.dataset.imageUrl;
            if (!imageUrl) return;
            const modal = document.getElementById('machine-image-modal');
            const image = document.getElementById('materials-image-preview');
            if (!modal || !image) return;
            image.src = imageUrl;
            image.alt = button.dataset.imageAlt || 'Machine image';
            modal.setAttribute('aria-hidden', 'false');
        });
    });

    document.querySelectorAll('[data-modal-close]').forEach((button) => {
        button.addEventListener('click', () => {
            button.closest('.materials-modal').setAttribute('aria-hidden', 'true');
        });
    });

    document.querySelectorAll('.materials-modal').forEach((modal) => {
        modal.addEventListener('click', (event) => {
            if (event.target === modal && !modal.hasAttribute('data-static-backdrop')) {
                modal.setAttribute('aria-hidden', 'true');
            }
        });
    });

    const submitForm = async (form, url, redirectUrl) => {
        const button = form.querySelector('.materials-submit-button');
        button.disabled = true;
        try {
            await requestJson(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(Object.fromEntries(new FormData(form)))
            });
            window.location.href = redirectUrl || window.location.href;
        } catch (error) {
            window.alert(error.message);
            button.disabled = false;
        }
    };

    document
        .querySelector('.materials-create-machine-form')
        ?.addEventListener('submit', (event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const button = form.querySelector('.materials-submit-button');
            button.disabled = true;
            const formData = new FormData(form);
            formData.set('workshopId', form.dataset.workshopId);
            requestJson('/materials/api/machines', {
                method: 'POST',
                body: formData
            })
                .then(() => {
                    window.location.href = `/materials/workshop/${form.dataset.workshopId}`;
                })
                .catch((error) => {
                    window.alert(error.message);
                    button.disabled = false;
                });
        });

    document
        .querySelector('.materials-create-material-form')
        ?.addEventListener('submit', (event) => {
            event.preventDefault();
            const form = event.currentTarget;
            if (!form.elements.materialId?.value) {
            window.alert(t('Please select a material from Inventory first.'));
                return;
            }
            const button = form.querySelector('.materials-submit-button');
            button.disabled = true;
            fetch(`/materials/api/machines/${form.dataset.machineId}/materials`, {
                method: 'POST',
                body: new FormData(form)
            })
                .then(async (response) => {
                    if (!response.ok) {
                        const body = await response.json().catch(() => ({}));
                        throw new Error(body.error || 'Failed to create material.');
                    }
                    window.location.reload();
                })
                .catch((error) => {
                    window.alert(error.message);
                    button.disabled = false;
                });
        });

    const removalModal = document.getElementById('material-removal-modal');
    let pendingRemovalForm = null;

    const submitMaterialMovement = async (form, operation, button) => {
        button.disabled = true;
        try {
            await requestJson(
                `/materials/api/machines/${form.dataset.machineId}/materials/${form.dataset.materialId}/${operation}`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ quantity: form.elements.quantity.value })
                }
            );
            window.location.reload();
        } catch (error) {
            window.alert(error.message);
            button.disabled = false;
        }
    };

    document.querySelectorAll('.materials-use-form').forEach((form) => {
        form.addEventListener('submit', (event) => {
            event.preventDefault();
            const button = event.submitter || form.querySelector('.materials-use-plus');
            submitMaterialMovement(form, 'install', button);
        });
    });

    document.querySelectorAll('.materials-use-minus').forEach((button) => {
        button.addEventListener('click', () => {
            pendingRemovalForm = button.closest('.materials-use-form');
            if (removalModal && pendingRemovalForm) removalModal.setAttribute('aria-hidden', 'false');
        });
    });

    document.querySelectorAll('[data-removal-operation]').forEach((button) => {
        button.addEventListener('click', () => {
            if (!pendingRemovalForm) return;
            const form = pendingRemovalForm;
            pendingRemovalForm = null;
            removalModal?.setAttribute('aria-hidden', 'true');
            submitMaterialMovement(form, button.dataset.removalOperation, button);
        });
    });

    removalModal?.querySelector('[data-modal-close]')?.addEventListener('click', () => {
        pendingRemovalForm = null;
    });
    removalModal?.addEventListener('click', (event) => {
        if (
            event.target === removalModal &&
            !removalModal.hasAttribute('data-static-backdrop')
        ) {
            pendingRemovalForm = null;
        }
    });

    document.querySelectorAll('.materials-open-material-edit').forEach((button) => {
        button.addEventListener('click', (event) => {
            event.preventDefault();
            const form = document.querySelector('.materials-edit-material-form');
            if (!form) return;
            form.elements.materialId.value = button.dataset.materialId;
            form.elements.name.value = button.dataset.materialName || '';
            form.elements.model.value = button.dataset.materialModel || '';
            form.elements.supplier.value = button.dataset.materialSupplier || '';
            form.elements.expiryDate.value = button.dataset.materialExpiryDate || '';
            if (form.elements.operatingLifeMonths) {
                form.elements.operatingLifeMonths.value = button.dataset.materialOperatingLifeMonths || '';
            }
            form.elements.remark.value = button.dataset.materialRemark || '';
            const modal = document.getElementById(button.dataset.modal);
            if (modal) modal.setAttribute('aria-hidden', 'false');
        });
    });

    document.querySelector('.materials-edit-material-form')?.addEventListener('submit', (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const button = form.querySelector('.materials-submit-button');
        button.disabled = true;
        fetch(`/materials/api/materials/${form.elements.materialId.value}`, {
            method: 'PUT',
            body: new FormData(form)
        })
            .then(async (response) => {
                if (!response.ok) {
                    const body = await response.json().catch(() => ({}));
                    throw new Error(body.error || 'Failed to update material.');
                }
                const body = await response.json().catch(() => ({}));
                if (body.imageWarning) window.alert(body.imageWarning);
                window.location.reload();
            })
            .catch((error) => {
                window.alert(error.message);
                button.disabled = false;
            });
    });

    document.querySelector('.materials-edit-machine-form')?.addEventListener('submit', (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const button = form.querySelector('.materials-submit-button');
        const machineId = form.elements.machineId.value;
        button.disabled = true;
        requestJson(`/materials/api/machines/${machineId}`, {
            method: 'PUT',
            body: new FormData(form)
        })
            .then(() => window.location.reload())
            .catch((error) => {
                window.alert(error.message);
                button.disabled = false;
            });
    });

    document.querySelectorAll('.materials-delete-machine').forEach((button) => {
        button.addEventListener('click', async (event) => {
            event.preventDefault();
            event.stopPropagation();
        if (!window.confirm(`${t('Delete machine')} "${button.dataset.machineName}"?`)) return;
            try {
                await requestJson(`/materials/api/machines/${button.dataset.machineId}`, {
                    method: 'DELETE'
                });
                window.location.reload();
            } catch (error) {
                window.alert(error.message);
            }
        });
    });

    document.querySelectorAll('.materials-delete-material').forEach((button) => {
        button.addEventListener('click', async () => {
            if (
                !window.confirm(
                    `Remove material "${button.dataset.materialName}" from this machine?`
                )
            )
                return;
            try {
                await requestJson(
                    `/materials/api/machines/${button.dataset.machineId}/materials/${button.dataset.materialId}`,
                    { method: 'DELETE' }
                );
                window.location.reload();
            } catch (error) {
                window.alert(error.message);
            }
        });
    });

    document.querySelectorAll('.materials-upload').forEach((form) => {
        form.addEventListener('submit', async (event) => {
            event.preventDefault();
            const button = form.querySelector('button');
            button.disabled = true;
            try {
                const response = await fetch(
                    `/materials/api/images/${form.dataset.entityType}/${form.dataset.entityId}`,
                    {
                        method: 'POST',
                        body: new FormData(form)
                    }
                );
                if (!response.ok) throw new Error((await response.json()).error || 'Upload failed');
                window.location.reload();
            } catch (error) {
                window.alert(error.message);
                button.disabled = false;
            }
        });
    });
});

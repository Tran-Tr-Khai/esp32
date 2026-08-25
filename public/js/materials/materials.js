document.addEventListener('DOMContentLoaded', () => {
    const setupMaterialAutocomplete = () => {
        const form = document.querySelector('.materials-create-material-form');
        if (!form) return;

        const nameInput = form.querySelector('.materials-material-search-input');
        if (!nameInput) return;

        const searchUrl = form.dataset.materialSearchUrl || '/materials/api/materials/suggestions';
        const modelInput = form.elements.model;
        const supplierInput = form.elements.supplier;
        const inventoryInput = form.elements.inventory;
        const usesInput = form.elements.numberOfUses;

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
                throw new Error(body.error || 'Failed to load material suggestions.');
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

                optionButton.appendChild(primary);
                optionButton.appendChild(secondary);

                optionButton.addEventListener('mousedown', (event) => {
                    event.preventDefault();
                    nameInput.value = item.name || '';
                    if (modelInput) modelInput.value = item.model || '';
                    if (supplierInput) supplierInput.value = item.supplier || '';
                    if (inventoryInput) inventoryInput.value = String(item.inventory || 0);
                    if (usesInput && item.numberOfUses != null) {
                        usesInput.value = String(item.numberOfUses);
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

        nameInput.addEventListener('focus', () => requestAndRender(nameInput.value.trim()));
        nameInput.addEventListener('input', () => requestAndRender(nameInput.value.trim()));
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
        const teamId = form.dataset.teamId;
        const workshopId = form.dataset.workshopId;
        const modelInput = form.elements.model;
        const manufacturerInput = form.elements.manufacturer;
        const statusInput = form.elements.status;
        const storageLocationInput = form.elements.storageLocation;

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
            if (teamId) params.set('teamId', teamId);
            if (workshopId) params.set('workshopId', workshopId);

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

                const details = [item.model, item.manufacturer].filter(Boolean).join(' • ');
                const secondary = document.createElement('span');
                secondary.className = 'materials-autocomplete-secondary';
                secondary.textContent = details || 'No model/manufacturer';

                optionButton.appendChild(primary);
                optionButton.appendChild(secondary);

                optionButton.addEventListener('mousedown', (event) => {
                    event.preventDefault();
                    nameInput.value = item.name || '';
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

        nameInput.addEventListener('focus', () => requestAndRender(nameInput.value.trim()));
        nameInput.addEventListener('input', () => requestAndRender(nameInput.value.trim()));
        nameInput.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') closeMenu();
        });

        document.addEventListener('click', (event) => {
            if (event.target === nameInput || menu.contains(event.target)) return;
            closeMenu();
        });
    };

    setupMachineAutocomplete();

    const chartCanvas = document.getElementById('materials-team-machine-chart');
    const chartData = window.materialsTeamMachineChart;
    if (chartCanvas && chartData && window.Chart) {
        new Chart(chartCanvas, {
            type: 'bar',
            data: {
                labels: chartData.labels,
                datasets: [
                    {
                        label: 'Machines',
                        data: chartData.data,
                        backgroundColor: '#da700d',
                        borderRadius: 5,
                        borderSkipped: false,
                        maxBarThickness: 42
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: { displayColors: false }
                },
                scales: {
                    x: {
                        grid: { display: false },
                        ticks: { color: '#718087', font: { size: 11 } }
                    },
                    y: {
                        beginAtZero: true,
                        ticks: { precision: 0, color: '#718087', font: { size: 11 } },
                        grid: { color: '#e8eeeb' }
                    }
                }
            }
        });
    }

    const requestJson = async (url, options) => {
        const response = await fetch(url, options);
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || 'Request failed');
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
            form.elements.name.value = button.dataset.machineName || '';
            form.elements.model.value = button.dataset.machineModel || '';
            form.elements.manufacturer.value = button.dataset.machineManufacturer || '';
            form.elements.status.value = button.dataset.machineStatus || 'Active';
            if (form.elements.storageLocation) {
                form.elements.storageLocation.value = button.dataset.machineLocation || '';
            }
            form.elements.description.value = button.dataset.machineDescription || '';
            form.elements.specifications.value = button.dataset.machineSpecifications || '';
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
            if (event.target === modal) modal.setAttribute('aria-hidden', 'true');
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
            requestJson('/materials/api/machines', {
                method: 'POST',
                body: new FormData(form)
            })
                .then(() => {
                    window.location.href = `/materials/workshop/${form.dataset.workshopId}?team=${form.dataset.teamId}`;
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

    document.querySelectorAll('.materials-use-form').forEach((form) => {
        form.addEventListener('submit', async (event) => {
            event.preventDefault();
            const button = event.submitter || form.querySelector('button');
            button.disabled = true;
            try {
                const operation = button.dataset.operation === 'remove' ? 'unuse' : 'use';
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
        });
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
            form.elements.numberOfUses.value = button.dataset.materialUses || '';
            form.elements.inventory.value = button.dataset.materialInventory || '0';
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
            if (!window.confirm(`Delete machine "${button.dataset.machineName}"?`)) return;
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

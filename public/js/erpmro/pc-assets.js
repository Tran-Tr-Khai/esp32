(() => {
    const importNotice = document.querySelector('.mro-pc-assets-notice');
    if (importNotice) {
        window.setTimeout(() => {
            importNotice.hidden = true;
        }, 10000);
    }

    const dialog = document.getElementById('mro-pc-assets-import-dialog');
    const form = document.getElementById('mro-pc-assets-import-form');
    const fileInput = document.getElementById('mro-pc-assets-file');
    const filePicker = dialog?.querySelector('.mro-pc-assets-file-picker');
    const previewBox = dialog?.querySelector('.mro-pc-assets-preview');
    const errorBox = dialog?.querySelector('.mro-pc-assets-import-error');
    const confirmLabel = dialog?.querySelector('[data-confirm-full-replace-label]');
    const confirmInput = dialog?.querySelector('[data-confirm-full-replace]');
    const commitButton = dialog?.querySelector('[data-commit-pc-import]');
    if (
        !dialog ||
        !form ||
        !fileInput ||
        !filePicker ||
        !previewBox ||
        !errorBox ||
        !confirmLabel ||
        !confirmInput ||
        !commitButton
    ) {
        return;
    }

    let previewToken = '';
    let isBusy = false;

    const clearError = () => {
        errorBox.hidden = true;
        errorBox.textContent = '';
    };

    const resetPreview = () => {
        previewToken = '';
        confirmInput.checked = false;
        confirmLabel.hidden = true;
        commitButton.hidden = true;
        commitButton.disabled = true;
        dialog.classList.remove('is-wide');
        filePicker.classList.remove('is-compact');
        previewBox.classList.remove('is-ready');
        previewBox.textContent = 'Chọn file Excel để xem thống kê và kiểm tra dữ liệu trước khi thay snapshot.';
    };

    const setBusy = (busy) => {
        isBusy = busy;
        fileInput.disabled = busy;
        commitButton.disabled = busy || !previewToken || !confirmInput.checked;
    };

    dialog.querySelectorAll('[data-close-pc-import]').forEach((button) => {
        button.addEventListener('click', () => {
            if (!isBusy) dialog.close();
        });
    });

    document.querySelector('[data-open-pc-import]')?.addEventListener('click', () => {
        clearError();
        resetPreview();
        fileInput.value = '';
        dialog.showModal();
    });

    fileInput.addEventListener('change', () => {
        clearError();
        resetPreview();
        if (fileInput.files?.[0]) previewSelectedFile();
    });

    confirmInput.addEventListener('change', () => {
        commitButton.disabled = isBusy || !previewToken || !confirmInput.checked;
    });

    form.addEventListener('submit', (event) => event.preventDefault());

    async function previewSelectedFile() {
        const selectedFile = fileInput.files?.[0];
        if (!selectedFile) return;

        const formData = new FormData(form);
        setBusy(true);
        previewBox.classList.add('is-ready');
        previewBox.textContent = `Đang đọc ${selectedFile.name} và kiểm tra dữ liệu…`;

        try {
            const response = await fetch('/management/api/pc-assets/preview', {
                method: 'POST',
                body: formData,
                credentials: 'same-origin',
                headers: { Accept: 'application/json' }
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || 'Không thể đọc file Excel.');

            previewToken = result.token;
            renderPreview(result);
            dialog.classList.add('is-wide');
            filePicker.classList.add('is-compact');
            confirmLabel.hidden = false;
            commitButton.hidden = false;
            commitButton.disabled = !confirmInput.checked;
        } catch (error) {
            previewBox.classList.remove('is-ready');
            previewBox.textContent = 'Chưa có snapshot nào được thay đổi.';
            errorBox.textContent = error.message || 'Không thể xem trước file.';
            errorBox.hidden = false;
            fileInput.value = '';
        } finally {
            setBusy(false);
        }
    }

    function renderPreview(result) {
        const summary = document.createElement('p');
        summary.className = 'mro-google-sync-summary';
        summary.textContent = `File ${result.filename}: ${result.rowCount} thiết bị sẽ thay ${result.currentCount} thiết bị hiện tại.`;

        const stats = document.createElement('div');
        stats.className = 'mro-google-sync-stats mro-pc-assets-preview-stats';
        [
            ['Tổng thiết bị', result.rowCount],
            ['PC', result.pcCount],
            ['Laptop', result.laptopCount],
            ['Bộ phận', result.departmentCount]
        ].forEach(([label, value]) => {
            const stat = document.createElement('div');
            const tone = { PC: 'is-create', Laptop: 'is-update', 'Bộ phận': 'is-review' }[label] || '';
            stat.className = `mro-google-sync-stat ${tone}`.trim();
            const count = document.createElement('strong');
            count.textContent = String(value ?? 0);
            const caption = document.createElement('span');
            caption.textContent = label;
            stat.append(count, caption);
            stats.append(stat);
        });

        const tableTitle = document.createElement('h3');
        tableTitle.className = 'mro-google-sync-table-title';
        tableTitle.textContent = 'Chi tiết thiết bị trong file';

        const tableWrap = document.createElement('div');
        tableWrap.className = 'mro-google-sync-table-wrap mro-pc-assets-preview-table-wrap';
        const table = document.createElement('table');
        table.className = 'mro-google-sync-table';
        const thead = document.createElement('thead');
        const headerRow = document.createElement('tr');
        ['No.', 'Bộ phận', 'Người sử dụng / PC', 'Model', 'Loại'].forEach((label) => {
            const cell = document.createElement('th');
            cell.scope = 'col';
            cell.textContent = label;
            headerRow.append(cell);
        });
        thead.append(headerRow);

        const tbody = document.createElement('tbody');
        const previewRows = result.previewRows || [];
        for (const row of previewRows) {
            const tableRow = document.createElement('tr');
            [row.no, row.department, row.name, row.model || '—', row.type].forEach((value) => {
                const cell = document.createElement('td');
                cell.textContent = String(value ?? '—');
                tableRow.append(cell);
            });
            tbody.append(tableRow);
        }
        table.append(thead, tbody);
        tableWrap.append(table);

        const previewContent = [summary, stats, tableTitle, tableWrap];
        if (result.previewRowsTruncated) {
            const more = document.createElement('p');
            more.className = 'mro-google-sync-more';
            more.textContent = `Đang hiển thị 100 dòng đầu trong tổng số ${result.rowCount} dòng.`;
            previewContent.push(more);
        }
        previewBox.replaceChildren(...previewContent);
        previewBox.classList.add('is-ready');
    }

    commitButton.addEventListener('click', async () => {
        if (!previewToken || !confirmInput.checked || isBusy) return;
        clearError();
        setBusy(true);
        commitButton.textContent = 'Đang nhập…';
        try {
            const response = await fetch('/management/api/pc-assets/replace', {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    Accept: 'application/json',
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ token: previewToken, confirmFullReplace: true })
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || 'Không thể nhập snapshot.');
            window.location.assign(result.url);
        } catch (error) {
            errorBox.textContent = error.message || 'Không thể nhập snapshot.';
            errorBox.hidden = false;
        } finally {
            setBusy(false);
            commitButton.textContent = 'Thay toàn bộ snapshot';
        }
    });
})();

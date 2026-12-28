(() => {
    const localizedText = (vietnamese, english) =>
        window.AppI18n?.getLanguage() === 'en' ? english : vietnamese;

    const updatedAt = document.querySelector('[data-pc-assets-updated]');
    const updateTimestamp = () => {
        const timestamp = updatedAt?.dataset.timestamp;
        if (!timestamp) return;
        const locale = window.AppI18n?.getLanguage() === 'en' ? 'en-US' : 'vi-VN';
        updatedAt.textContent = new Intl.DateTimeFormat(locale, {
            dateStyle: 'medium',
            timeStyle: 'short',
            timeZone: 'Asia/Ho_Chi_Minh'
        }).format(new Date(timestamp));
    };
    updateTimestamp();
    window.addEventListener('app-language-change', updateTimestamp);

    const assetFilterForm = document.querySelector('.mro-pc-assets-filters');
    const siteFilter = assetFilterForm?.elements.namedItem('site');
    const departmentFilter = assetFilterForm?.elements.namedItem('department');
    siteFilter?.addEventListener('change', () => {
        if (departmentFilter) departmentFilter.value = '';
        assetFilterForm.requestSubmit();
    });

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
    let lastPreviewResult = null;
    let lastImportError = '';

    const clearError = () => {
        lastImportError = '';
        errorBox.hidden = true;
        errorBox.textContent = '';
    };

    const resetPreview = () => {
        previewToken = '';
        lastPreviewResult = null;
        confirmInput.checked = false;
        confirmLabel.hidden = true;
        commitButton.hidden = true;
        commitButton.disabled = true;
        dialog.classList.remove('is-wide');
        filePicker.classList.remove('is-compact');
        previewBox.classList.remove('is-ready');
        previewBox.textContent = localizedText(
            'Chọn file Excel để xem số thiết bị của từng cơ sở và kiểm tra dữ liệu trước khi thay snapshot.',
            'Choose an Excel file to review device counts by site and validate it before replacing the snapshot.'
        );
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
        previewBox.textContent = localizedText(
            `Đang đọc ${selectedFile.name} và kiểm tra dữ liệu…`,
            `Reading ${selectedFile.name} and validating the workbook…`
        );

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
            previewBox.textContent = localizedText(
                'Chưa có snapshot nào được thay đổi.',
                'No snapshot has been changed.'
            );
            lastImportError = error.message || 'Không thể xem trước file.';
            errorBox.textContent = localizeImportError(lastImportError);
            errorBox.hidden = false;
            fileInput.value = '';
        } finally {
            setBusy(false);
        }
    }

    function renderPreview(result) {
        lastPreviewResult = result;
        const summary = document.createElement('p');
        summary.className = 'mro-google-sync-summary';
        summary.textContent = localizedText(
            `File ${result.filename}: ${result.rowCount} thiết bị sẽ thay ${result.currentCount} thiết bị hiện tại.`,
            `File ${result.filename}: ${result.rowCount} devices will replace the current ${result.currentCount} devices.`
        );

        const stats = document.createElement('div');
        stats.className = 'mro-google-sync-stats mro-pc-assets-preview-stats';
        [
            { label: localizedText('Tổng thiết bị', 'Total devices'), value: result.rowCount },
            { label: 'PNS1', value: result.pns1Count },
            { label: 'PNS2', value: result.pns2Count },
            { label: 'PC', value: result.pcCount, tone: 'is-create' },
            { label: 'Laptop', value: result.laptopCount, tone: 'is-update' },
            { label: localizedText('Số bộ phận', 'Departments'), value: result.departmentCount }
        ].forEach(({ label, value, tone }) => {
            const stat = document.createElement('div');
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
        tableTitle.textContent = localizedText('Chi tiết thiết bị trong file', 'Preview rows by site');

        const tableWrap = document.createElement('div');
        tableWrap.className = 'mro-google-sync-table-wrap mro-pc-assets-preview-table-wrap';
        const table = document.createElement('table');
        table.className = 'mro-google-sync-table';
        const thead = document.createElement('thead');
        const headerRow = document.createElement('tr');
        [
            'No.',
            localizedText('Cơ sở', 'Site'),
            localizedText('Bộ phận', 'Department'),
            localizedText('Người sử dụng / PC', 'Assigned user / PC'),
            'Model',
            localizedText('Loại', 'Type')
        ].forEach((label) => {
            const cell = document.createElement('th');
            cell.scope = 'col';
            cell.textContent = label;
            headerRow.append(cell);
        });
        thead.append(headerRow);

        const tbody = document.createElement('tbody');
        tbody.dataset.i18nSkip = 'true';
        const previewRows = result.previewRows || [];
        for (const row of previewRows) {
            const tableRow = document.createElement('tr');
            const type = row.type || localizedText('Chưa phân loại', 'Unclassified');
            [row.no, row.site, row.department, row.name, row.model || '—', type].forEach((value) => {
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
            more.textContent = localizedText(
                `Đang hiển thị tối đa ${result.previewRowsPerSite} dòng mỗi cơ sở (${previewRows.length} trong tổng số ${result.rowCount} dòng).`,
                `Showing up to ${result.previewRowsPerSite} rows per site (${previewRows.length} of ${result.rowCount} total).`
            );
            previewContent.push(more);
        }
        previewBox.replaceChildren(...previewContent);
        previewBox.classList.add('is-ready');
    }

    function localizeImportError(message) {
        if (window.AppI18n?.getLanguage() !== 'en') return message;
        const translated = window.AppI18n?.t(message);
        if (translated && translated !== message) return translated;

        return message
            .replaceAll(
                /Sheet (PNS1|PNS2), dòng (\d+): No\. phải là số nguyên dương\./g,
                'Sheet $1, row $2: No. must be a positive integer.'
            )
            .replaceAll(
                /Sheet (PNS1|PNS2), dòng (\d+): No\. (\d+) bị trùng trong (PNS1|PNS2)\./g,
                'Sheet $1, row $2: No. $3 is duplicated in $4.'
            )
            .replaceAll(/Sheet (PNS1|PNS2), dòng (\d+): thiếu Department\./g, 'Sheet $1, row $2: Department is required.')
            .replaceAll(/Sheet (PNS1|PNS2), dòng (\d+): thiếu Name PC\./g, 'Sheet $1, row $2: Name PC is required.')
            .replaceAll(
                /Sheet (PNS1|PNS2), dòng (\d+): Type phải là PC hoặc LAPTOP\./g,
                'Sheet $1, row $2: Type must be PC or LAPTOP.'
            )
            .replaceAll(
                /Sheet (PNS1|PNS2), không tìm thấy hàng tiêu đề gồm No\., Department, Name PC và Type trong 15 dòng đầu\./g,
                'Sheet $1: Could not find the No., Department, Name PC, and Type headers in the first 15 rows.'
            )
            .replaceAll(
                /Sheet (PNS1|PNS2), dòng (\d+): (Department|Name PC|Windows|Model|Specifications|RAM|Monitor|Notes) vượt quá 3\.000 ký tự\./g,
                'Sheet $1, row $2: $3 exceeds 3,000 characters.'
            )
            .replaceAll(
                /File cần có đủ hai sheet PNS1 và PNS2\. Thiếu: (PNS1(?:, PNS2)?|PNS2)\./g,
                'The workbook must include both PNS1 and PNS2 sheets. Missing: $1.'
            )
            .replaceAll(
                /File có nhiều hơn một sheet dữ liệu cho (PNS1|PNS2)\./g,
                'The workbook has more than one data sheet for $1.'
            )
            .replaceAll(/Còn (\d+) lỗi khác\./g, '$1 more errors.');
    }

    window.addEventListener('app-language-change', () => {
        if (lastPreviewResult) renderPreview(lastPreviewResult);
        else if (isBusy && fileInput.files?.[0]) {
            const filename = fileInput.files[0].name;
            previewBox.textContent = localizedText(
                `Đang đọc ${filename} và kiểm tra dữ liệu…`,
                `Reading ${filename} and validating the workbook…`
            );
        } else if (!isBusy) {
            previewBox.textContent = localizedText(
                'Chọn file Excel để xem số thiết bị của từng cơ sở và kiểm tra dữ liệu trước khi thay snapshot.',
                'Choose an Excel file to review device counts by site and validate it before replacing the snapshot.'
            );
        }
        if (lastImportError) errorBox.textContent = localizeImportError(lastImportError);
        if (isBusy && lastPreviewResult)
            commitButton.textContent = localizedText('Đang nhập…', 'Importing…');
    });

    commitButton.addEventListener('click', async () => {
        if (!previewToken || !confirmInput.checked || isBusy) return;
        clearError();
        setBusy(true);
        commitButton.textContent = localizedText('Đang nhập…', 'Importing…');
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
            lastImportError = error.message || 'Không thể nhập snapshot.';
            errorBox.textContent = localizeImportError(lastImportError);
            errorBox.hidden = false;
        } finally {
            setBusy(false);
            commitButton.textContent = localizedText('Thay toàn bộ snapshot', 'Replace full snapshot');
        }
    });
})();

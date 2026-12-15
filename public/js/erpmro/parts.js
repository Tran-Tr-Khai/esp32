(() => {
    const createDialog = document.querySelector('#mro-part-create-dialog');
    const syncDialog = document.querySelector('#mro-part-google-sync-dialog');
    const historyDialog = document.querySelector('#mro-part-history-dialog');
    const form = document.querySelector('#mro-part-create-form');
    const message = document.querySelector('.mro-parts-dialog-message');
    const historyMonth = document.querySelector('#mro-part-history-month');
    const historySummary = document.querySelector('#mro-part-history-summary');
    const historyRows = document.querySelector('#mro-part-history-rows');
    let editingCode = null;
    if (!createDialog || !syncDialog) return;

    document.querySelector('[data-open-part-create]')?.addEventListener('click', () => {
        editingCode = null;
        form.reset();
        form.elements.code.readOnly = false;
        document.querySelector('#mro-part-form-title').textContent = 'Thêm vật tư';
        form.querySelector('[type="submit"]').textContent = 'Lưu vật tư';
        createDialog.showModal();
    });
    document.querySelectorAll('[data-edit-part]').forEach((button) =>
        button.addEventListener('click', () => {
            editingCode = button.dataset.code;
            form.elements.confirm_stock.checked = false;
            window.erpmroApi.setFormValues(form, {
                code: button.dataset.code,
                name: button.dataset.name,
                model: button.dataset.model,
                supplier: button.dataset.supplier,
                purchase_place: button.dataset.purchasePlace || '',
                purchase_price: button.dataset.purchasePrice || '',
                purchase_date: button.dataset.purchaseDate || '',
                note: button.dataset.note || '',
                scope: button.dataset.scope,
                stock_quantity: button.dataset.stock,
                unit: button.dataset.unit,
                storage_location: button.dataset.storage
            });
            form.elements.code.readOnly = true;
            document.querySelector('#mro-part-form-title').textContent = 'Sửa vật tư';
            form.querySelector('[type="submit"]').textContent = 'Lưu thay đổi';
            createDialog.showModal();
        })
    );
    createDialog
        .querySelectorAll('[data-close-part-dialog]')
        .forEach((button) =>
            button.addEventListener('click', () => button.closest('dialog').close())
        );

    async function request(url, options) {
        const response = await fetch(url, options);
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Không thể xử lý dữ liệu.');
        return result;
    }

    let activeHistoryCode = '';
    let historyRequestId = 0;
    const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 3 });
    const historyEmptyRow = (text) => {
        const row = document.createElement('tr');
        const cell = document.createElement('td');
        cell.className = 'mro-part-history-empty';
        cell.colSpan = 3;
        cell.textContent = text;
        row.append(cell);
        return row;
    };

    async function loadPartHistory() {
        if (!activeHistoryCode || !historyRows || !historyMonth) return;
        const requestId = ++historyRequestId;
        const month = historyMonth.value || 'all';
        historySummary.textContent = 'Đang tải lịch sử sử dụng…';
        historyRows.replaceChildren(historyEmptyRow('Đang tải dữ liệu…'));
        try {
            const result = await request(
                `/maintenance/api/parts/${encodeURIComponent(activeHistoryCode)}/usage-history?month=${encodeURIComponent(month)}`
            );
            if (requestId !== historyRequestId) return;
            const selectedMonth = month;
            historyMonth.replaceChildren(new Option('Tất cả tháng', 'all'));
            result.months.forEach((value) => {
                historyMonth.add(new Option(`${value.slice(5, 7)}/${value.slice(0, 4)}`, value));
            });
            historyMonth.value = selectedMonth;
            const totalUses = result.rows.reduce((sum, row) => sum + Number(row.useCount || 0), 0);
            historySummary.textContent = `${number.format(totalUses)} lượt sử dụng · ${result.rows.length} đợt thay thế`;
            if (!result.rows.length) {
                historyRows.replaceChildren(
                    historyEmptyRow(
                        month === 'all'
                            ? 'Chưa có lịch sử thay thế linh kiện này.'
                            : 'Không có lần sử dụng nào trong tháng đã chọn.'
                    )
                );
                return;
            }
            const fragment = document.createDocumentFragment();
            result.rows.forEach((item) => {
                const row = document.createElement('tr');
                const dateCell = document.createElement('td');
                dateCell.textContent = item.date
                    ? item.date.slice(0, 10).split('-').reverse().join('/')
                    : '—';
                const machineCell = document.createElement('td');
                if (item.machineCode) {
                    const machineLink = document.createElement('a');
                    machineLink.href = item.machineId
                        ? `/maintenance/machines/${encodeURIComponent(item.machineId)}?highlight=${encodeURIComponent(`repair-${item.repairId}`)}#repairs`
                        : `/maintenance/machines?q=${encodeURIComponent(item.machineCode)}`;
                    machineLink.textContent = item.machineCode;
                    machineCell.append(machineLink);
                } else {
                    machineCell.textContent = item.machineCode || '—';
                }
                const countCell = document.createElement('td');
                countCell.className = 'mro-cell-number';
                countCell.textContent = number.format(Number(item.useCount || 0));
                row.append(dateCell, machineCell, countCell);
                fragment.append(row);
            });
            historyRows.replaceChildren(fragment);
        } catch (error) {
            if (requestId !== historyRequestId) return;
            historySummary.textContent = error.message;
            historyRows.replaceChildren(historyEmptyRow('Không tải được lịch sử sử dụng.'));
        }
    }

    document.querySelectorAll('[data-part-history]').forEach((button) => {
        button.addEventListener('click', () => {
            activeHistoryCode = button.dataset.code || '';
            document.querySelector('#mro-part-history-title').textContent =
                `${button.dataset.name || 'Linh kiện'} · ${activeHistoryCode}`;
            historyMonth.value = 'all';
            historyDialog.showModal();
            loadPartHistory();
        });
    });
    historyMonth?.addEventListener('change', loadPartHistory);
    historyDialog
        ?.querySelectorAll('[data-close-part-history]')
        .forEach((button) => button.addEventListener('click', () => historyDialog.close()));

    window.erpmroApi.bindForm({
        form,
        errorElement: message,
        fallbackMessage: 'Không thể lưu vật tư.',
        getButtonText: () => (editingCode ? 'Lưu thay đổi' : 'Lưu vật tư'),
        getLoadingText: () => 'Đang lưu…',
        request: () =>
            window.erpmroApi.request(
                editingCode
                    ? `/maintenance/api/parts/${encodeURIComponent(editingCode)}`
                    : '/maintenance/api/parts',
                {
                    method: editingCode ? 'PUT' : 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(Object.fromEntries(new FormData(form)))
                },
                'Không thể lưu vật tư.'
            ),
        onSuccess: () => location.reload()
    });

    function partPreviewModel(result) {
        const pending = result.create + result.update;
        return {
            summary: pending ? `${pending} vật tư mới hoặc thay đổi cần đồng bộ.` : null,
            stats: pending
                ? [
                      { value: result.create, label: 'Thêm mới', tone: 'create' },
                      { value: result.update, label: 'Cập nhật', tone: 'update' },
                      { value: result.review, label: 'Bỏ qua để đối soát', tone: 'review' }
                  ]
                : [],
            scopes: pending
                ? result.byScope
                      .filter((item) => item.create + item.update > 0)
                      .map((item) => `${item.scope}: ${item.create} thêm · ${item.update} cập nhật`)
                : [],
            status: pending
                ? null
                : {
                      text:
                          result.total === 0
                              ? 'Google Sheet không có vật tư để đồng bộ.'
                              : result.review
                                ? `Không có thay đổi cần đồng bộ. ${result.unchanged} vật tư đã khớp; ${result.review} dòng xung đột cần đối soát.`
                                : 'Danh mục vật tư đã khớp với Google Sheet. Không có thay đổi cần đồng bộ.',
                      tone: result.review ? 'warning' : result.total === 0 ? 'info' : 'success'
                  },
            notices:
                pending && result.review
                    ? [
                          {
                              text: `${result.review} dòng xung đột được giữ lại để đối soát, không đưa vào lượt đồng bộ này.`,
                              tone: 'warning'
                          }
                      ]
                    : [],
            table: pending
                ? {
                      title: 'Dòng sẽ được đồng bộ',
                      columns: ['Mã', 'Tên vật tư', 'Phạm vi', 'Kết quả'],
                      rows: result.sample.map((item) => ({
                          values: [
                              item.code,
                              item.name,
                              item.scope,
                              item.action === 'update' ? 'Cập nhật' : 'Tạo mới'
                          ],
                          tone: item.action === 'update' ? 'update' : 'create'
                      })),
                      more: result.more
                  }
                : null
        };
    }

    window.erpmroGoogleSheetSync.bind({
        dialogSelector: '#mro-part-google-sync-dialog',
        previewSelector: '#mro-part-google-preview',
        commitSelector: '[data-commit-google-parts]',
        openSelector: '[data-open-google-parts-sync]',
        closeSelector: '[data-close-part-dialog]',
        previewUrl: '/maintenance/api/parts/google-preview',
        syncUrl: '/maintenance/api/parts/google-sync',
        previewLoadingText: 'Đang đọc Google Sheet...',
        syncingButtonText: 'Đang đồng bộ...',
        buttonText: 'Đồng bộ dữ liệu',
        previewButtonText: (result) => {
            const pending = result.create + result.update;
            return pending ? `Đồng bộ ${pending} vật tư` : 'Không có thay đổi';
        },
        canSync: (result) => result.create + result.update > 0,
        previewModel: partPreviewModel,
        syncingText: 'Đang đồng bộ vật tư mới hoặc có thay đổi...',
        completionModel: (result) => ({
            status: {
                text: `Đã thêm ${result.create} vật tư, cập nhật ${result.update}.`,
                tone: 'success'
            },
            notices: result.review
                ? [
                      {
                          text: `${result.review} dòng xung đột vẫn chưa được đồng bộ.`,
                          tone: 'warning'
                      }
                  ]
                : []
        }),
        afterSync: () => window.setTimeout(() => location.reload(), 700)
    });
})();

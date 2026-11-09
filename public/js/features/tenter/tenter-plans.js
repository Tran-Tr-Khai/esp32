const fileInput = document.getElementById('tplan-file');
const previewButton = document.getElementById('tplan-preview');
const importButton = document.getElementById('tplan-import');
const message = document.getElementById('tplan-message');
const result = document.getElementById('tplan-result');
const summary = document.getElementById('tplan-summary');
const warnings = document.getElementById('tplan-warnings');
const ordersBody = document.getElementById('tplan-orders');
const format = (value) =>
    new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(value);

function setBusy(busy) {
    fileInput.disabled = busy;
    previewButton.disabled = busy;
    importButton.disabled = busy || !result.dataset.ready;
}

async function upload(path) {
    const file = fileInput.files?.[0];
    if (!file) throw new Error('Hãy chọn file 7449 trước.');
    const body = new FormData();
    body.append('file', file);
    const response = await fetch(path, { method: 'POST', body });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || `Không thể xử lý file (${response.status})`);
    return payload;
}

function renderPreview(payload) {
    result.hidden = false;
    result.dataset.ready = 'true';
    summary.replaceChildren();
    [
        ['SOP', payload.orderCount],
        ['Dòng hợp lệ', payload.rowCount],
        ['Tổng kế hoạch', `${format(payload.totalMeters)} m`]
    ].forEach(([label, value]) => {
        const card = document.createElement('div');
        const span = document.createElement('span');
        const strong = document.createElement('strong');
        span.textContent = label;
        strong.textContent = value;
        card.append(span, strong);
        summary.append(card);
    });

    warnings.hidden = !payload.warnings?.length;
    warnings.textContent = payload.warnings?.length
        ? `${payload.warnings.length} cảnh báo: ${payload.warnings.slice(0, 5).join(' · ')}`
        : '';
    ordersBody.replaceChildren(
        ...payload.orders.map((order) => {
            const row = document.createElement('tr');
            [
                order.sop,
                order.productionDate || '—',
                order.fabric || '—',
                order.color || '—',
                format(order.plannedRolls),
                `${format(order.plannedMeters)} m`
            ].forEach((value, index) => {
                const cell = document.createElement('td');
                cell.textContent = value;
                if (index === 0 || index === 5) cell.className = 'is-strong';
                row.append(cell);
            });
            return row;
        })
    );
}

previewButton.addEventListener('click', async () => {
    result.hidden = true;
    delete result.dataset.ready;
    setBusy(true);
    message.className = 'tplan-message';
    message.textContent = 'Đang đọc và kiểm tra file 7449…';
    try {
        const payload = await upload('/tenter/api/plans/preview');
        renderPreview(payload);
        message.className = 'tplan-message is-success';
        message.textContent = `Đã kiểm tra ${payload.filename}. Kiểm tra preview rồi xác nhận cập nhật.`;
    } catch (error) {
        message.className = 'tplan-message is-error';
        message.textContent = error.message;
    } finally {
        setBusy(false);
    }
});

importButton.addEventListener('click', async () => {
    setBusy(true);
    message.className = 'tplan-message';
    message.textContent = 'Đang cập nhật kế hoạch SOP…';
    try {
        const payload = await upload('/tenter/api/plans/import');
        message.className = 'tplan-message is-success';
        message.textContent = `Đã cập nhật ${payload.importedCount} SOP · ${format(payload.totalMeters)} m kế hoạch.`;
        delete result.dataset.ready;
    } catch (error) {
        message.className = 'tplan-message is-error';
        message.textContent = error.message;
    } finally {
        setBusy(false);
    }
});

fileInput.addEventListener('change', () => {
    result.hidden = true;
    delete result.dataset.ready;
    importButton.disabled = true;
    message.className = 'tplan-message';
    message.textContent = fileInput.files?.[0]?.name || 'Chọn file XLS hoặc XLSX để kiểm tra.';
});

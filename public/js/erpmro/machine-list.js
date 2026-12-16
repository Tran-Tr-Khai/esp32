(() => {
    const page = document.querySelector('.mro-assets-page');
    const dialog = document.getElementById('mro-machine-dialog');
    const form = document.getElementById('mro-machine-form');
    if (!page || !dialog || !form) return;

    const siteSelect = form.elements.siteCode;
    const locationSelect = form.elements.locationId;
    const errorBox = form.querySelector('.mro-assets-form-error');
    const submit = form.querySelector('button[type="submit"]');
    const dialogTitle = document.getElementById('mro-machine-dialog-title');
    const dialogDescription = dialog.querySelector('.mro-assets-dialog-head p');
    const codeInput = form.elements.code;
    let editingMachineId = null;

    const filterSite = page.querySelector('.mro-assets-toolbar [name="site"]');
    const filterLocation = page.querySelector('.mro-assets-toolbar [name="location"]');
    function syncFilterLocations() {
        const siteId = filterSite.selectedOptions[0]?.dataset.siteId;
        for (const option of filterLocation.options) {
            if (!option.value) continue;
            option.hidden = Boolean(siteId) && option.dataset.siteId !== siteId;
            option.disabled = option.hidden;
        }
        if (filterLocation.selectedOptions[0]?.disabled) filterLocation.value = '';
    }
    filterSite.addEventListener('change', syncFilterLocations);
    syncFilterLocations();

    function syncLocations() {
        const siteId = siteSelect.selectedOptions[0]?.dataset.siteId;
        for (const option of locationSelect.options) {
            if (!option.value) continue;
            option.hidden = option.dataset.siteId !== siteId;
            option.disabled = option.hidden;
        }
        if (locationSelect.selectedOptions[0]?.disabled) locationSelect.value = '';
    }

    function openDialog() {
        editingMachineId = null;
        form.reset();
        errorBox.hidden = true;
        codeInput.readOnly = false;
        dialogTitle.textContent = 'Thêm thiết bị';
        dialogDescription.textContent =
            'Nhập thông tin nhận diện trước. Kế hoạch và tài liệu sẽ bổ sung trong hồ sơ máy.';
        submit.textContent = 'Tạo thiết bị';
        siteSelect.value = page.dataset.currentSite === 'all' ? '' : page.dataset.currentSite;
        syncLocations();
        dialog.showModal();
        siteSelect.focus();
    }

    page.querySelectorAll('[data-open-machine]').forEach((button) =>
        button.addEventListener('click', openDialog)
    );
    page.querySelectorAll('[data-edit-machine]').forEach((button) =>
        button.addEventListener('click', () => {
            editingMachineId = button.dataset.machineId;
            form.reset();
            errorBox.hidden = true;
            window.erpmroApi.setFormValues(form, {
                code: button.dataset.code,
                name: button.dataset.name,
                siteCode: button.dataset.siteCode,
                locationId: button.dataset.locationId,
                groupCode: button.dataset.groupCode,
                machineType: button.dataset.machineType,
                functionDescription: button.dataset.functionDescription,
                dimensions: button.dataset.dimensions,
                teamId: button.dataset.teamId,
                model: button.dataset.model,
                manufacturer: button.dataset.manufacturer
            });
            codeInput.readOnly = true;
            dialogTitle.textContent = 'Sửa thông tin thiết bị';
            dialogDescription.textContent =
                'Mã thiết bị được giữ cố định để bảo toàn liên kết với lịch sử bảo trì và kế hoạch PM.';
            submit.textContent = 'Lưu thay đổi';
            syncLocations();
            dialog.showModal();
            form.elements.name.focus();
        })
    );
    dialog
        .querySelectorAll('[data-close-machine]')
        .forEach((button) => button.addEventListener('click', () => dialog.close()));
    siteSelect.addEventListener('change', syncLocations);
    window.erpmroApi.bindForm({
        form,
        submitButton: submit,
        errorElement: errorBox,
        fallbackMessage: 'Không thể lưu thiết bị.',
        getButtonText: () => (editingMachineId ? 'Lưu thay đổi' : 'Tạo thiết bị'),
        getLoadingText: () => (editingMachineId ? 'Đang lưu…' : 'Đang tạo…'),
        request: () => {
            const input = Object.fromEntries(new FormData(form));
            return window.erpmroApi.request(
                editingMachineId
                    ? `/maintenance/api/machines/${encodeURIComponent(editingMachineId)}`
                    : '/maintenance/api/machines',
                {
                    method: editingMachineId ? 'PUT' : 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(input)
                },
                editingMachineId ? 'Không thể cập nhật thiết bị.' : 'Không thể tạo thiết bị.'
            );
        },
        onSuccess: (result) => {
            if (editingMachineId) window.location.reload();
            else window.location.assign(result.url);
        }
    });

    function machinePreviewModel(result) {
        const pending = result.create + result.update;
        const noChangeText =
            result.total === 0
                ? 'Google Sheet không có dòng thiết bị nào.'
                : result.review
                  ? `Không có thay đổi hợp lệ cần đồng bộ. ${result.unchanged} thiết bị đã khớp; ${result.review} dòng bị bỏ qua do dữ liệu chưa hợp lệ. Sửa các dòng trong bảng bên dưới trên Google Sheet rồi xem trước lại.`
                  : 'Tất cả thiết bị trong Google Sheet đã khớp. Không có thay đổi cần đồng bộ.';
        const tables = [];
        if (pending && result.rows.length) {
            tables.push({
                title: 'Thiết bị sẽ được thêm hoặc cập nhật',
                columns: [
                    'Workshop',
                    'Dòng Sheet',
                    'Mã máy',
                    'Tên máy',
                    'Nhóm máy',
                    'Chức năng',
                    'Kích thước',
                    'Thao tác đồng bộ'
                ],
                rows: result.rows.map((item) => ({
                    values: [
                        item.workshop,
                        item.sourceRow,
                        item.code,
                        item.name,
                        item.machineType,
                        item.functionDescription,
                        item.dimensions,
                        item.action === 'update' ? 'Cập nhật' : 'Thêm mới'
                    ],
                    tone: item.action === 'update' ? 'update' : 'create'
                })),
                more: result.more
            });
        }
        if (result.reviewRows?.length) {
            tables.push({
                title: 'Dòng bị bỏ qua — cần sửa trong Google Sheet',
                columns: ['Workshop', 'Dòng Sheet', 'Mã máy', 'Tên máy', 'Lỗi cần sửa'],
                rows: result.reviewRows.map((item) => ({
                    values: [item.workshop, item.sourceRow, item.code, item.name, item.issue],
                    tone: 'review'
                })),
                more: result.reviewMore,
                moreLabel: `Còn ${result.reviewMore} dòng lỗi khác chưa hiển thị.`
            });
        }
        return {
            summary: pending ? `${pending} thiết bị sẽ được thêm hoặc cập nhật.` : null,
            stats: result.total
                ? [
                      { value: result.create, label: 'Sẽ thêm', tone: 'create' },
                      { value: result.update, label: 'Sẽ cập nhật', tone: 'update' },
                      { value: result.unchanged, label: 'Đã khớp dữ liệu', tone: 'neutral' },
                      { value: result.review, label: 'Bị bỏ qua, cần sửa', tone: 'review' }
                  ]
                : [],
            scopes: pending
                ? result.byWorkshop
                      .filter((item) => item.create + item.update > 0)
                      .map(
                          (item) =>
                              `${item.workshop}: ${item.create + item.update} thiết bị cần đồng bộ`
                      )
                : [],
            status: pending
                ? null
                : {
                      text: noChangeText,
                      tone: result.review ? 'warning' : result.total === 0 ? 'info' : 'success'
                  },
            notices:
                pending && result.review
                    ? [
                          {
                              text: 'Các dòng có lỗi được liệt kê bên dưới sẽ bị bỏ qua. Sửa chúng trong Google Sheet rồi xem trước lại; thiết bị hợp lệ vẫn có thể được đồng bộ.',
                              tone: 'warning'
                          }
                      ]
                    : [],
            tables
        };
    }

    window.erpmroGoogleSheetSync.bind({
        dialogSelector: '#mro-assets-import-dialog',
        previewSelector: '#mro-assets-import-dialog .mro-google-sync-preview',
        commitSelector: '[data-commit-google-sync]',
        openSelector: '[data-open-google-sync]',
        closeSelector: '[data-close-asset-import]',
        previewUrl: '/maintenance/api/machines/google-preview',
        syncUrl: '/maintenance/api/machines/google-sync',
        previewLoadingText: 'Đang đọc danh sách thiết bị từ 4 workshop trên Google Sheet...',
        syncingButtonText: 'Đang đồng bộ...',
        buttonText: 'Đồng bộ máy',
        previewButtonText: (result) => {
            const pending = result.create + result.update;
            return pending ? `Đồng bộ ${pending} thiết bị` : 'Không có thiết bị cần đồng bộ';
        },
        canSync: (result) => result.create + result.update > 0,
        previewModel: machinePreviewModel,
        syncingText: 'Đang thêm thiết bị mới và cập nhật thông tin thay đổi...',
        afterSync: (result) => window.location.assign(result.url)
    });
})();

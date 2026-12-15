(() => {
    const preview = document.querySelector('#mro-repair-import-preview');
    if (!preview) return;

    function repairPreviewModel(result) {
        const pendingRecords = result.create + result.update + result.review;
        const groups = result.sample || [];
        const machineActionLabels = {
            create: 'thêm mới',
            update: 'cập nhật',
            unchanged: 'đã khớp',
            review: 'kiểm tra'
        };
        const notices = [];
        if (result.machinesToCreate) {
            notices.push({
                text: `${result.machinesToCreate} thiết bị đủ thông tin sẽ được thêm vào danh mục khi đồng bộ.`,
                tone: 'info'
            });
        }
        if (groups.some((group) => group.machines.length > 1)) {
            notices.push({
                text: 'Với sự kiện có nhiều máy, nhập mỗi mã máy thành một dòng trong ô Asset Code và tên tương ứng trong ô Machine Name, theo cùng thứ tự. Khi đồng bộ, mỗi máy sẽ có một bản ghi riêng trong lịch sử của máy đó.',
                tone: 'info'
            });
        }
        if (result.conflicts) {
            notices.push({
                text: `${result.conflicts} dòng Sheet có số sự kiện đã tồn tại nhưng không khớp được với dữ liệu cũ. Kiểm tra cột máy, ngày và nội dung; nếu đây là sự cố khác, hãy dùng số sự kiện riêng.`,
                tone: 'warning'
            });
        }

        return {
            summary: pendingRecords
                ? `${result.pendingGroups} dòng Google Sheet cần xử lý (${pendingRecords} bản ghi máy).`
                : null,
            stats: pendingRecords
                ? [
                      { value: result.create, label: 'Thêm vào lịch sử máy', tone: 'create' },
                      { value: result.update, label: 'Cập nhật hồ sơ máy', tone: 'update' },
                      { value: result.review, label: 'Cần kiểm tra', tone: 'review' }
                  ]
                : [],
            status: pendingRecords
                ? null
                : {
                      text:
                          result.total === 0
                              ? 'Google Sheet không có dòng lịch sử để đồng bộ.'
                              : result.unresolved
                                ? `Không có thay đổi mới. ${result.unresolved} dòng lỗi đã được ghi nhận trước đó để đối soát.`
                                : 'Lịch sử đã khớp với Google Sheet. Không có dòng mới hoặc thay đổi cần đồng bộ.',
                      tone: result.total === 0 ? 'info' : result.unresolved ? 'warning' : 'success'
                  },
            notices,
            table: groups.length
                ? {
                      title: 'Sự kiện cần xử lý (nhóm theo dòng Google Sheet)',
                      columns: [
                          'Sự kiện',
                          'Dòng Sheet',
                          'Máy liên quan',
                          'Nội dung',
                          'Kết quả / Việc cần làm'
                      ],
                      rows: groups.map((item) => ({
                          values: [
                              item.event,
                              item.row,
                              item.machines
                                  .map(
                                      ({ code, action }) =>
                                          `${code} (${machineActionLabels[action] || action})`
                                  )
                                  .join(' · '),
                              item.incident,
                              item.issues.join(' · ') || item.actionSummary
                          ],
                          tone: item.issues.length ? 'review' : item.action
                      })),
                      more: result.more,
                      moreLabel: `Còn ${result.more} dòng Google Sheet cần xem.`
                  }
                : null
        };
    }

    function repairCompletionModel(result) {
        const messages =
            result.create + result.update
                ? [`Đã thêm ${result.create} bản ghi máy`, `cập nhật ${result.update} bản ghi máy`]
                : ['Đã kiểm tra Sheet. Không có bản ghi máy mới hoặc thay đổi'];
        const notices = [];
        if (result.machinesCreated)
            notices.push({
                text: `Đã thêm ${result.machinesCreated} thiết bị vào danh mục.`,
                tone: 'success'
            });
        if (result.images.added)
            notices.push({
                text: `Đã tải ${result.images.added} ảnh mới.`,
                tone: 'success'
            });
        if (result.review)
            notices.push({
                text: `Đã giữ ${result.review} bản ghi máy để đối soát.`,
                tone: 'warning'
            });
        if (result.images.partial) {
            notices.push({
                text: `Đã quét ảnh của ${result.images.sourceRowsVisible}/${result.images.sourceRowsTotal} dòng Sheet đang hiển thị.`,
                tone: 'info'
            });
        }
        return {
            status: {
                text: `${messages.join(' · ')}.`,
                tone: 'success'
            },
            notices
        };
    }

    window.erpmroGoogleSheetSync.bind({
        dialogSelector: '#mro-repair-import-dialog',
        previewSelector: '#mro-repair-import-preview',
        commitSelector: '[data-commit-repair-import]',
        openSelector: '[data-open-google-import]',
        closeSelector: '[data-close-repair-import]',
        previewUrl: '/maintenance/api/repair-history/google-preview',
        syncUrl: '/maintenance/api/repair-history/google-import',
        previewLoadingText: 'Đang kiểm tra Google Sheet...',
        syncingButtonText: 'Đang đồng bộ...',
        syncingText: 'Đang đồng bộ dữ liệu và ảnh...',
        buttonText: 'Đồng bộ dữ liệu',
        previewButtonText: (result) => {
            if (result.conflicts) return 'Sửa xung đột trước khi đồng bộ';
            const pending = result.create + result.update + result.review;
            return pending ? `Đồng bộ ${pending} bản ghi máy` : 'Kiểm tra ảnh mới';
        },
        canSync: (result) => result.total > 0 && !result.conflicts,
        previewModel: repairPreviewModel,
        completionModel: repairCompletionModel,
        afterSync: () => window.setTimeout(() => location.reload(), 2200)
    });
})();

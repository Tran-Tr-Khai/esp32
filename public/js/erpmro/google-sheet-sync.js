(() => {
    function renderFeedback(target, text, tone = 'info') {
        target.replaceChildren();
        const message = document.createElement('p');
        message.className = `mro-google-sync-status is-${tone}`;
        message.textContent = text;
        target.append(message);
    }

    function renderPreview(target, model) {
        target.replaceChildren();
        if (model.summary) {
            const summary = document.createElement('p');
            summary.className = 'mro-google-sync-summary';
            summary.textContent = model.summary;
            target.append(summary);
        }

        if (model.stats?.length) {
            const stats = document.createElement('div');
            stats.className = 'mro-google-sync-stats';
            for (const item of model.stats) {
                const card = document.createElement('div');
                card.className = `mro-google-sync-stat is-${item.tone || 'neutral'}`;
                const value = document.createElement('strong');
                value.textContent = item.value;
                const label = document.createElement('span');
                label.textContent = item.label;
                card.append(value, label);
                stats.append(card);
            }
            target.append(stats);
        }

        if (model.scopes?.length) {
            const scopes = document.createElement('div');
            scopes.className = 'mro-google-sync-scopes';
            for (const label of model.scopes) {
                const scope = document.createElement('span');
                scope.textContent = label;
                scopes.append(scope);
            }
            target.append(scopes);
        }

        if (model.status) renderFeedbackInto(target, model.status.text, model.status.tone);

        if (model.notices?.length) {
            const notices = document.createElement('div');
            notices.className = 'mro-google-sync-notices';
            for (const item of model.notices) {
                const notice = document.createElement('p');
                notice.className = `mro-google-sync-status is-${item.tone || 'info'}`;
                notice.textContent = item.text;
                notices.append(notice);
            }
            target.append(notices);
        }

        const tables = model.tables || (model.table ? [model.table] : []);
        for (const tableModel of tables) {
            if (!tableModel.rows?.length) continue;
            const heading = document.createElement('h3');
            heading.className = 'mro-google-sync-table-title';
            heading.textContent = tableModel.title || 'Dòng cần đồng bộ';
            const wrapper = document.createElement('div');
            wrapper.className = 'mro-google-sync-table-wrap';
            const table = document.createElement('table');
            table.className = 'mro-google-sync-table';
            const head = table.createTHead().insertRow();
            for (const label of tableModel.columns) {
                const cell = document.createElement('th');
                cell.scope = 'col';
                cell.textContent = label;
                head.append(cell);
            }
            const body = table.createTBody();
            for (const item of tableModel.rows) {
                const row = body.insertRow();
                item.values.forEach((value, index) => {
                    const cell = row.insertCell();
                    cell.textContent = value == null || value === '' ? '—' : value;
                    if (index === item.values.length - 1 && item.tone)
                        cell.className = `is-${item.tone}`;
                });
            }
            wrapper.append(table);
            target.append(heading, wrapper);
            if (tableModel.more) {
                const more = document.createElement('p');
                more.className = 'mro-google-sync-more';
                more.textContent =
                    tableModel.moreLabel ||
                    `Còn ${tableModel.more} dòng cần xem trong lần đồng bộ này.`;
                target.append(more);
            }
        }
    }

    function renderFeedbackInto(target, text, tone = 'info') {
        const message = document.createElement('p');
        message.className = `mro-google-sync-status is-${tone}`;
        message.textContent = text;
        target.append(message);
    }

    async function request(url, options) {
        const response = await fetch(url, options);
        const result = await response.json();
        if (!response.ok) {
            const error = new Error(result.error || 'Không thể đồng bộ Google Sheet.');
            error.status = response.status;
            throw error;
        }
        return result;
    }

    function bind(config) {
        const dialog = document.querySelector(config.dialogSelector);
        const preview = document.querySelector(config.previewSelector);
        const commit = document.querySelector(config.commitSelector);
        if (!dialog || !preview || !commit) return;

        let fingerprint = null;
        let previewResult = null;
        const buttonText = config.buttonText || 'Đồng bộ dữ liệu';
        const getButtonText = () =>
            previewResult && config.previewButtonText
                ? config.previewButtonText(previewResult) || buttonText
                : buttonText;
        const canSync = (result) => Boolean(result && config.canSync?.(result) !== false);

        async function open() {
            fingerprint = null;
            previewResult = null;
            commit.disabled = true;
            commit.textContent = buttonText;
            renderFeedback(preview, config.previewLoadingText || 'Đang đọc Google Sheet...');
            dialog.showModal();
            try {
                const result = await request(config.previewUrl);
                if (!result.fingerprint)
                    throw new Error('Google Sheet không trả về mã kiểm tra dữ liệu.');
                fingerprint = result.fingerprint;
                previewResult = result;
                renderPreview(preview, config.previewModel(result));
                commit.textContent = getButtonText();
                commit.disabled = !canSync(result);
            } catch (error) {
                renderFeedback(preview, error.message, 'error');
            }
        }

        async function sync() {
            if (!fingerprint || !canSync(previewResult)) return;
            commit.disabled = true;
            commit.textContent = config.syncingButtonText || 'Đang đồng bộ...';
            renderFeedback(preview, config.syncingText || 'Đang đồng bộ dữ liệu...');
            try {
                const result = await request(config.syncUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ fingerprint })
                });
                renderPreview(
                    preview,
                    config.completionModel?.(result) || {
                        status: { text: 'Đã đồng bộ dữ liệu.', tone: 'success' }
                    }
                );
                commit.textContent = config.completeButtonText || 'Đã đồng bộ';
                config.afterSync?.(result);
            } catch (error) {
                renderFeedback(preview, error.message, 'error');
                if (error.status === 409) {
                    fingerprint = null;
                    previewResult = null;
                }
                commit.textContent = getButtonText();
                commit.disabled = !fingerprint || !canSync(previewResult);
                config.onSyncError?.(error);
            }
        }

        document
            .querySelectorAll(config.openSelector)
            .forEach((button) => button.addEventListener('click', open));
        dialog
            .querySelectorAll(config.closeSelector)
            .forEach((button) => button.addEventListener('click', () => dialog.close()));
        commit.addEventListener('click', sync);
    }

    window.erpmroGoogleSheetSync = { bind };
})();

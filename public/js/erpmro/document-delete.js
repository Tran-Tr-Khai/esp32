(() => {
    const dialog = document.querySelector('#mro-document-delete-dialog');
    const form = document.querySelector('#mro-document-delete-form');
    const name = dialog?.querySelector('[data-document-delete-name]');
    const message = dialog?.querySelector('[data-document-delete-message]');
    const password = form?.elements.password;
    const submit = form?.querySelector('[type="submit"]');
    if (!dialog || !form || !name || !message || !password || !submit) return;

    let documentId = '';

    document.querySelectorAll('[data-delete-document]').forEach((button) => {
        button.addEventListener('click', () => {
            documentId = button.dataset.deleteDocument || '';
            name.textContent = button.dataset.documentTitle || '';
            password.value = '';
            message.textContent = '';
            message.hidden = true;
            dialog.showModal();
            password.focus();
        });
    });

    dialog
        .querySelectorAll('[data-close-document-delete]')
        .forEach((button) => button.addEventListener('click', () => dialog.close()));
    dialog.addEventListener('click', (event) => {
        if (event.target === dialog) dialog.close();
    });

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (!documentId) return;

        message.textContent = '';
        message.hidden = true;
        submit.disabled = true;
        const originalText = submit.textContent;
        submit.textContent = 'Đang xác nhận…';

        try {
            const response = await fetch(
                `/maintenance/api/documents/${encodeURIComponent(documentId)}`,
                {
                    method: 'DELETE',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ password: password.value })
                }
            );
            const result = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(result.message || 'Không thể xóa tài liệu.');
            dialog.close();
            window.location.reload();
        } catch (error) {
            message.textContent = error.message || 'Không thể xóa tài liệu.';
            message.hidden = false;
            password.value = '';
            password.focus();
        } finally {
            submit.disabled = false;
            submit.textContent = originalText;
        }
    });
})();

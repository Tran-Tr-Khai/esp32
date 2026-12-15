(() => {
    const dialog = document.querySelector('#mro-document-viewer');
    const triggers = [...document.querySelectorAll('[data-document-preview]')];
    if (!dialog || !triggers.length) return;

    const closeButton = dialog.querySelector('[data-document-viewer-close]');
    const frame = dialog.querySelector('[data-document-viewer-frame]');
    const image = dialog.querySelector('[data-document-viewer-image]');
    const fallback = dialog.querySelector('[data-document-viewer-fallback]');
    const download = dialog.querySelector('[data-document-viewer-download]');
    const title = dialog.querySelector('[data-document-viewer-title]');

    function openDocument(trigger) {
        const url = trigger.href;
        const mimeType = trigger.dataset.documentMime || '';
        title.textContent = trigger.dataset.documentTitle || 'Tài liệu';

        if (mimeType.startsWith('image/')) {
            image.src = url;
            image.hidden = false;
        } else if (mimeType === 'application/pdf') {
            frame.src = url;
            frame.title = title.textContent;
            frame.hidden = false;
        } else {
            download.href = `${url}?download=1`;
            fallback.hidden = false;
        }

        dialog.showModal();
        closeButton.focus();
    }

    triggers.forEach((trigger) => {
        trigger.addEventListener('click', (event) => {
            event.preventDefault();
            openDocument(trigger);
        });
    });

    closeButton.addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (event) => {
        if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener('close', () => {
        frame.removeAttribute('src');
        frame.hidden = true;
        image.removeAttribute('src');
        image.hidden = true;
        fallback.hidden = true;
    });
})();

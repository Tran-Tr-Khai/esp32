(() => {
    const selector =
        '.mro-assets-image-cell img, .mro-machine-photo:not(.mro-machine-photo-empty), .mro-repair-photo-grid img, .mro-table-photo';
    const targets = document.querySelectorAll(selector);
    if (!targets.length) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'mro-image-viewer';
    dialog.setAttribute('aria-label', 'Xem ảnh lớn');
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'mro-image-viewer-close';
    close.setAttribute('aria-label', 'Đóng ảnh');
    close.textContent = '×';
    const image = document.createElement('img');
    image.alt = '';
    const caption = document.createElement('p');
    dialog.append(close, image, caption);
    document.body.append(dialog);

    function fullSizeSource(target) {
        const source = new URL(
            target.dataset.fullSrc || target.currentSrc || target.src,
            window.location.href
        );
        source.searchParams.set('size', 'original');
        return source.href;
    }

    function show(target) {
        image.src = fullSizeSource(target);
        image.alt = target.alt || 'Ảnh thiết bị';
        caption.textContent = target.alt || '';
        dialog.showModal();
        close.focus();
    }
    close.addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (event) => {
        if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener('close', () => {
        image.removeAttribute('src');
    });
    targets.forEach((target) => {
        target.tabIndex = 0;
        target.setAttribute('role', 'button');
        target.setAttribute('aria-label', `Xem lớn: ${target.alt || 'ảnh'}`);
        target.addEventListener('click', (event) => {
            event.preventDefault();
            show(target);
        });
        target.addEventListener('keydown', (event) => {
            if (!['Enter', ' '].includes(event.key)) return;
            event.preventDefault();
            show(target);
        });
    });
})();
